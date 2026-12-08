// בדיקות מקומיות ל-WF13, ה-Webhook הציבורי: בדיקת הבקשה, מגבלת קצב, ליד, מעקב הזמנה וצ'אט.
// הרצה:  node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, run, rec, hook } = require('./wf13-harness');

const CHECK = load('wf13-public-check.js');
const TRACK = load('wf13-track.js');
const LEAD = load('wf13-lead-reply.js');
const CHAT = load('wf13-chat-reply.js');

const check = (body, opts = {}) => run(CHECK, { input: hook(body, opts.headers), staticData: opts.staticData || {} })[0];

const ORDER = {
  storeOrderId: 'SE-10247',
  customer: { name: 'נועה בדיקה', email: 'Noa.Test@Example.com', phone: '050-123-4567', city: 'חיפה' },
  lines: [{ sku: 'se-au-3001', qty: 1 }, { sku: 'SE-AU-3001', qty: 2 }],
  shipping: { method: 'courier' },
};

test('פעולה לא מוכרת: 400 unknown_action', () => {
  const r = check({ action: 'drop.table', payload: {} });
  assert.equal(r.route, 'error');
  assert.equal(r.httpStatus, 400);
  assert.equal(r.response.status, 'unknown_action');
});

test('גוף שאינו אובייקט, או בלי payload: 400 invalid', () => {
  assert.equal(check('hello').response.status, 'invalid');
  assert.equal(check({ action: 'chat' }).response.status, 'invalid');
  assert.equal(check([1, 2]).httpStatus, 400);
});

test('מקור לא מורשה: 403. בלי Origin (curl) מותר', () => {
  assert.equal(check({ action: 'chat', payload: { sessionId: 'abcdefgh12', message: 'שלום' } }, { headers: { origin: 'https://evil.example' } }).httpStatus, 403);
  assert.equal(check({ action: 'chat', payload: { sessionId: 'abcdefgh12', message: 'שלום' } }, { headers: { origin: '' } }).route, 'chat');
});

test('גוף ארוך מדי נדחה', () => {
  const r = check({ action: 'chat', payload: { sessionId: 'abcdefgh12', message: 'א'.repeat(9000) } });
  assert.equal(r.response.status, 'too_large');
});

test('lead.create: שדות WF3 בשמות שלו, מקור App, מייל באותיות קטנות', () => {
  const r = check({ action: 'lead.create', payload: { name: ' דנה  כהן ', email: 'Dana@Example.com', phone: '050-1112222', interest: 'מסך למשרד' } });
  assert.equal(r.route, 'lead.create');
  assert.deepEqual(r.payload, { Name: 'דנה כהן', Email: 'dana@example.com', Phone: '050-1112222', Company: '', Interest: 'מסך למשרד', Source: 'App' });
});

test('lead.create: מייל שבור או מירכאות נדחים לפני Airtable', () => {
  const r = check({ action: 'lead.create', payload: { name: 'דנה', email: 'x"@a.com', interest: 'שאלה' } });
  assert.equal(r.response.status, 'invalid');
  assert.match(r.response.message, /מייל/);
});

test('order.create: שורות זהות מתאחדות, מק"ט לאותיות גדולות, אין מחיר מהדפדפן', () => {
  const r = check({ action: 'order.create', payload: Object.assign({}, ORDER, { lines: [...ORDER.lines], total: 1 }) });
  assert.equal(r.route, 'order.create');
  assert.deepEqual(r.payload.lines, [{ sku: 'SE-AU-3001', qty: 3 }]);
  assert.equal(r.payload.customer.email, 'noa.test@example.com');
  assert.equal(r.payload.total, undefined);
});

test('order.create: כמות מעל 10, משלוח לא מוכר, או 21 שורות נדחים', () => {
  assert.equal(check({ action: 'order.create', payload: Object.assign({}, ORDER, { lines: [{ sku: 'SE-AU-3001', qty: 11 }] }) }).response.status, 'invalid');
  assert.equal(check({ action: 'order.create', payload: Object.assign({}, ORDER, { shipping: { method: 'drone' } }) }).response.status, 'invalid');
  const many = Array.from({ length: 21 }, (_, i) => ({ sku: 'SE-AU-' + String(3000 + i), qty: 1 }));
  assert.equal(check({ action: 'order.create', payload: Object.assign({}, ORDER, { lines: many }) }).response.status, 'invalid');
});

test('payment.confirmed: דורש מייל, txId ו-provider sim. נוסחת החיפוש עם escape', () => {
  const ok = check({ action: 'payment.confirmed', payload: { orderId: 'ORD-0017', email: 'noa.test@example.com', txId: 'TX-abc123', amount: 1790, currency: 'ILS', method: 'card', installments: 3 } });
  assert.equal(ok.route, 'payment.confirmed');
  assert.equal(ok.formula.order, '{OrderId}="ORD-0017"');
  const bad = check({ action: 'payment.confirmed', payload: { orderId: 'ORD-0017', txId: 'TX-abc123', amount: 1790, provider: 'real', method: 'card' } });
  assert.equal(bad.response.status, 'invalid');
  assert.match(bad.response.message, /sim/);
  assert.match(bad.response.message, /מייל/);
});

test('payment.confirmed: bank לא מגיע מהדפדפן (רק אישור צוות)', () => {
  const r = check({ action: 'payment.confirmed', payload: { orderId: 'ORD-0017', email: 'a@b.co', txId: 'TX-abc123', amount: 10, method: 'bank' } });
  assert.equal(r.response.status, 'invalid');
});

test('order.track: מייל באותיות קטנות בנוסחה, מספר SE או ORD', () => {
  const r = check({ action: 'order.track', payload: { email: 'NOA@example.com', storeOrderId: 'SE-10231' } });
  assert.equal(r.formula.customer, 'LOWER({Email})="noa@example.com"');
  assert.equal(r.formula.order, '{StoreOrderId}="SE-10231"');
  assert.equal(check({ action: 'order.track', payload: { email: 'noa@example.com', orderId: 'SE-1" OR 1=1' } }).response.status, 'invalid');
});

test('מגבלת קצב: 20 בקשות לדקה ל-IP, ו-6 הודעות צ\'אט', () => {
  const staticData = {};
  const body = { action: 'order.track', payload: { email: 'a@b.co', orderId: 'ORD-0001' } };
  for (let i = 0; i < 20; i += 1) assert.equal(check(body, { staticData }).route, 'order.track');
  const r = check(body, { staticData });
  assert.equal(r.httpStatus, 429);
  assert.equal(r.response.status, 'rate_limited');
  // IP אחר לא מושפע
  assert.equal(check(body, { staticData, headers: { 'x-forwarded-for': '10.0.0.2, 172.16.0.1' } }).route, 'order.track');
  const chatData = {};
  const msg = { action: 'chat', payload: { sessionId: 'abcdefgh12', message: 'היי' } };
  for (let i = 0; i < 6; i += 1) assert.equal(check(msg, { staticData: chatData }).route, 'chat');
  assert.equal(check(msg, { staticData: chatData }).httpStatus, 429);
});

test('C2: מגבלת הקצב לפי cf-connecting-ip, ו-x-forwarded-for מזויף לא עוקף אותה', () => {
  const staticData = {};
  const body = { action: 'order.track', payload: { email: 'a@b.co', orderId: 'ORD-0001' } };
  // אותו לקוח אמיתי מאחורי Cloudflare, ובכל בקשה הוא ממציא x-forwarded-for אחר
  for (let i = 0; i < 20; i += 1) {
    const headers = { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '203.0.113.' + i + ', 198.51.100.7' };
    assert.equal(check(body, { staticData, headers }).route, 'order.track');
  }
  const r = check(body, { staticData, headers: { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '203.0.113.99' } });
  assert.equal(r.httpStatus, 429);
  // לקוח אחר עם cf-connecting-ip אחר לא מושפע
  assert.equal(check(body, { staticData, headers: { 'cf-connecting-ip': '198.51.100.8' } }).route, 'order.track');
  // בלי Cloudflare: x-real-ip ואז x-forwarded-for
  assert.equal(check(body, { staticData, headers: { 'x-real-ip': '192.0.2.1' } }).route, 'order.track');
});

test('מכסה יומית לצ\'אט: 300 הודעות תקינות ביום מכל ה-IP יחד, ואז הפניה לנציג בלי AI', () => {
  const staticData = {};
  const msg = { action: 'chat', payload: { sessionId: 'abcdefgh12', message: 'יש לכם אוזניות?' } };
  // כל IP שולח 5 הודעות, מתחת למגבלה של 6 בדקה, כך שרק המכסה היומית עוצרת
  for (let i = 0; i < 300; i += 1) {
    const ip = '10.1.' + Math.floor(i / 5) + '.1';
    assert.equal(check(msg, { staticData, headers: { 'x-forwarded-for': ip } }).route, 'chat', 'הודעה ' + (i + 1));
  }
  const r = check(msg, { staticData, headers: { 'x-forwarded-for': '10.9.9.9' } });
  assert.equal(r.httpStatus, 429);
  assert.equal(r.response.status, 'rate_limited');
  assert.match(r.response.message, /נציג אנושי/u);
  // פעולות אחרות (הזמנה, מעקב) לא נחסמות במכסה של הצ'אט
  assert.equal(check({ action: 'order.track', payload: { email: 'a@b.co', orderId: 'ORD-0001' } }, { staticData, headers: { 'x-forwarded-for': '10.9.9.9' } }).route, 'order.track');
});

test('מכסה יומית לצ\'אט: הודעה לא תקינה לא נספרת, ויום חדש מתחיל מאפס', () => {
  const staticData = {};
  check({ action: 'chat', payload: { sessionId: 'x', message: 'היי' } }, { staticData });
  assert.equal(staticData.chatDay, undefined);
  const old = { chatDay: { day: '2000-01-01', count: 999 } };
  assert.equal(check({ action: 'chat', payload: { sessionId: 'abcdefgh12', message: 'היי' } }, { staticData: old }).route, 'chat');
  assert.equal(old.chatDay.count, 1);
  assert.match(old.chatDay.day, /^\d{4}-\d{2}-\d{2}$/u);
});

test('מגבלת קצב: חלון ישן מתנקה', () => {
  const staticData = { rl: { '10.0.0.1': { start: Date.now() - 61000, count: 99, chat: 99 } } };
  assert.equal(check({ action: 'chat', payload: { sessionId: 'abcdefgh12', message: 'היי' } }, { staticData }).route, 'chat');
  assert.equal(staticData.rl['10.0.0.1'].count, 1);
});

/* ---------- order.track ---------- */
const trackNodes = (email, orderId, orders, customers) => ({
  'בדיקת הבקשה': [{ payload: { email, orderId, storeOrderId: '' } }],
  'הזמנה למעקב': orders,
  'לקוח למעקב': customers,
});
const C1 = rec({ CustomerId: 'CUST-0001', Email: 'noa.levi@example.com' });
const O1 = rec({ OrderId: 'ORD-0001', StoreOrderId: 'SE-10231', CustomerId: 'CUST-0001', Status: 'Shipped', Total: 1790, OrderDate: '2026-11-01', Notes: 'PAY:TX-secret' });

test('order.track: מייל והזמנה תואמים מחזירים מצב, בלי Notes', () => {
  const [r] = run(TRACK, { nodes: trackNodes('noa.levi@example.com', 'ORD-0001', [O1], [C1]) });
  assert.equal(r.response.status, 'found');
  assert.equal(r.response.order.statusText, 'נשלחה');
  assert.equal(JSON.stringify(r).includes('TX-secret'), false);
});

test('order.track: מייל לא קיים, הזמנה של לקוח אחר והזמנה לא קיימת מחזירים תשובה זהה', () => {
  const a = run(TRACK, { nodes: trackNodes('nobody@example.com', 'ORD-0001', [O1], []) })[0];
  const C2 = rec({ CustomerId: 'CUST-0002', Email: 'other@example.com' });
  const b = run(TRACK, { nodes: trackNodes('other@example.com', 'ORD-0001', [O1], [C2]) })[0];
  const c = run(TRACK, { nodes: trackNodes('noa.levi@example.com', 'ORD-0001', [{}], [C1]) })[0];
  assert.deepEqual(a, b);
  assert.deepEqual(b, c);
  assert.equal(a.response.status, 'not_found');
});

/* ---------- lead.create ---------- */
test('lead.create: תשובות WF3 ממופות ל-new / duplicate / invalid / unavailable', () => {
  const map = (j) => run(LEAD, { input: [j] })[0].response.status;
  assert.equal(map({ ok: true, recordId: 'rec1', status: 'New', isDuplicate: false }), 'new');
  assert.equal(map({ ok: true, recordId: 'rec1', status: 'Duplicate', isDuplicate: true }), 'duplicate');
  assert.equal(map({ ok: false, errors: 'מייל לא תקין: x@', errorLogId: 'recE' }), 'invalid');
  assert.equal(map({ error: { message: 'Workflow not found' } }), 'unavailable');
});

test('lead.create: הודעת השגיאה של WF3 לא יוצאת לאתר', () => {
  const [r] = run(LEAD, { input: [{ ok: false, errors: 'פרטי ErrorLog פנימיים', errorLogId: 'recE' }] });
  assert.equal(JSON.stringify(r).includes('ErrorLog'), false);
});

/* ---------- chat ---------- */
test('chat: צומת המוח כבוי (הקלט עובר כמו שהוא) = unavailable, 503', () => {
  const [r] = run(CHAT, { input: [{ route: 'chat', payload: { channel: 'web', sessionId: 'abcdefgh12', text: 'היי' } }] });
  assert.equal(r.httpStatus, 503);
  assert.deepEqual(r.response, { ok: false, status: 'unavailable', message: r.response.message });
  assert.match(r.response.message, /טופס/);
});

test('chat: תשובה מהמוח עוברת עם מקור והעברה לנציג', () => {
  const [r] = run(CHAT, { input: [{ reply: 'משלוח חינם מ-499 ₪ ומעלה, בשליח עד הבית.', source: 'משלוחים.md', handoff: false }] });
  assert.deepEqual(r.response, { ok: true, reply: 'משלוח חינם מ-499 ₪ ומעלה, בשליח עד הבית.', source: ['משלוחים.md'], handoff: false });
});

test('chat: העברה לנציג מ-WF5b: רק reply/source/handoff יוצאים לאתר (בלי kind ו-sessionId פנימי)', () => {
  const [r] = run(CHAT, { input: [{ reply: 'העברתי לנציג.', source: 'החזרות.md', handoff: true, kind: 'handoff', sessionId: 'web:abcdefgh12' }] });
  assert.deepEqual(r.response, { ok: true, reply: 'העברתי לנציג.', source: ['החזרות.md'], handoff: true });
  assert.equal(JSON.stringify(r).includes('web:'), false);
});

test('chat: שגיאה מהמוח = unavailable, בלי פרטי השגיאה', () => {
  const [r] = run(CHAT, { input: [{ error: { message: 'OpenAI 401 key sk-...' } }] });
  assert.equal(r.response.status, 'unavailable');
  assert.equal(JSON.stringify(r).includes('sk-'), false);
});

test('R47: table שמתאים לפעולה מתקבל, table אחר נדחה ב-400 wrong_table, בלי table עובד', () => {
  const lead = { name: 'דנה כהן', email: 'dana@example.com', interest: 'מסך למשרד' };
  assert.equal(check({ action: 'lead.create', table: 'Leads', payload: lead }).route, 'lead.create');
  assert.equal(check({ action: 'lead.create', payload: lead }).route, 'lead.create');
  const bad = check({ action: 'lead.create', table: 'Invoices', payload: lead });
  assert.equal(bad.httpStatus, 400);
  assert.equal(bad.response.status, 'wrong_table');
  assert.match(bad.response.message, /Leads/u);
  assert.equal(check({ action: 'order.track', table: 'Orders', payload: { email: 'noa@example.com', storeOrderId: 'SE-10231' } }).route, 'order.track');
  assert.equal(check({ action: 'chat', table: 'Tasks', payload: { sessionId: 'abcdefgh12', message: 'שלום' } }).response.status, 'wrong_table');
  // פעולה לא מוכרת נשארת unknown_action גם עם table
  assert.equal(check({ action: 'drop.table', table: 'Leads', payload: {} }).response.status, 'unknown_action');
});
