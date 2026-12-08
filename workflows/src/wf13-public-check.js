// WF13 · בדיקת בקשה שהגיעה מהאתר הציבורי (חנות, טופס, צ'אט).
// הקוד הזה רץ בצומת Code "בדיקת הבקשה" ב-WF13 (מצב Run Once for All Items).
// Why Code: אין לאתר שרת, ולכן אין סוד שאפשר לשמור בדפדפן. ההגנה כאן היא בדיקת מבנה קפדנית,
// מגבלות אורך, רשימת מקורות מותרים, ומגבלת קצב לכל כתובת IP (נשמרת ב-staticData של ה-workflow).
// בצמתים מוכנים זה היה דורש עשרות צמתי IF. הבדיקות המקומיות: tests/wf13-public.test.js.
//
// פלט: פריט אחד. route = שם הפעולה כשהכול תקין, או 'error' עם response ו-httpStatus.
// נוסחאות החיפוש ב-Airtable נבנות כאן מערכים שכבר עברו בדיקת תבנית, ועוד עוברות escape.

const ORIGINS = ['http://127.0.0.1:8795', 'http://localhost:8795', 'https://seanleo5989-svg.github.io'];
// chatPerDay: מכסה יומית לכל הצ'אט באתר יחד (כל ה-IP). כל תשובה עולה כמה עשיריות סנט ב-OpenAI, והיתרה שם בתשלום מראש,
// כך ששימוש חריג לא ירוקן אותה בזמן הבדיקה. מתאפסת בחצות, שעון ישראל
// R47: הבקשה יכולה לכלול table, כמו בדרישות ({ action, table, payload }). השרת עדיין קובע לאן לכתוב;
// table שנשלח חייב להתאים לפעולה. בקשה בלי table ממשיכה לעבוד. לצ'אט אין טבלה (הוא כותב ל-Tasks רק בהעברה לנציג)
const ACTION_TABLE = { 'lead.create': 'Leads', 'order.create': 'Orders', 'payment.confirmed': 'Orders', 'order.track': 'Orders', chat: '' };
const LIMITS = { windowMs: 60 * 1000, perIp: 20, chatPerIp: 6, chatPerDay: 300, maxBody: 8000, maxIps: 500 };
const SHIPPING = ['courier', 'locker', 'express'];
const PAY_METHODS = ['card', 'bit', 'wallet'];

const item = $input.first().json || {};
const headers = item.headers || {};
const body = item.body;

const text = (v) => (v === undefined || v === null ? '' : String(v)).replace(/\s+/gu, ' ').trim();
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// מייל: בלי רווחים, בלי מירכאות ולוכסן הפוך (כדי שלא יוכל לשבור נוסחה), עם נקודה בדומיין
const EMAIL = /^[^\s@"'\\<>(),;:]+@[^\s@"'\\<>(),;:]+\.[^\s@"'\\<>(),;:]{2,}$/u;
const q = (v) => '"' + String(v).replace(/\\/gu, '\\\\').replace(/"/gu, '\\"') + '"';

function fail(httpStatus, status, message) {
  return [{ json: { route: 'error', httpStatus, response: { ok: false, status, message } } }];
}

// 1. מקור הבקשה. דפדפן תמיד שולח Origin בבקשת POST עם JSON. בלי Origin (למשל curl) מותר, כי זה לא סוד בכל מקרה
const origin = text(headers.origin);
if (origin && !ORIGINS.includes(origin)) return fail(403, 'forbidden', 'הבקשה הגיעה ממקור לא מורשה');

// 2. מגבלת קצב לכל IP. ב-n8n staticData נשמר רק בהרצות אמיתיות (לא בהרצת בדיקה מהעורך)
// C2: הערך הראשון ב-x-forwarded-for הוא מה שהלקוח שלח, ולכן אפשר לזייף אותו. ב-n8n Cloud הבקשה עוברת ב-Cloudflare,
// שכותב את cf-connecting-ip בעצמו (ונבדק ב-08.12 שגם x-real-ip זהה לו). לכן הם קודמים, ו-x-forwarded-for רק גיבוי
const ip = text(String(headers['cf-connecting-ip'] || headers['x-real-ip'] || headers['x-forwarded-for'] || 'unknown').split(',')[0]) || 'unknown';
const store = $getWorkflowStaticData('global');
const now = Date.now();
store.rl = isObj(store.rl) ? store.rl : {};
for (const key of Object.keys(store.rl)) {
  if (now - (store.rl[key].start || 0) > LIMITS.windowMs) delete store.rl[key];
}
const keys = Object.keys(store.rl);
if (keys.length >= LIMITS.maxIps && !store.rl[ip]) delete store.rl[keys[0]];
const slot = store.rl[ip] || { start: now, count: 0, chat: 0 };
store.rl[ip] = slot;
slot.count += 1;
const isChat = isObj(body) && body.action === 'chat';
if (isChat) slot.chat += 1;
if (slot.count > LIMITS.perIp || (isChat && slot.chat > LIMITS.chatPerIp)) {
  return fail(429, 'rate_limited', 'יותר מדי בקשות בזמן קצר. אפשר לנסות שוב בעוד דקה');
}

// 3. מעטפה: { action, payload }
if (!isObj(body)) return fail(400, 'invalid', 'הבקשה לא במבנה הנכון');
let size = 0;
try { size = JSON.stringify(body).length; } catch (error) { size = Infinity; }
if (size > LIMITS.maxBody) return fail(400, 'too_large', 'הבקשה ארוכה מדי');
const action = text(body.action);
const p = isObj(body.payload) ? body.payload : null;
if (!p) return fail(400, 'invalid', 'חסר payload בבקשה');

// table (R47): רק לפעולה מוכרת. פעולה לא מוכרת נדחית למטה עם unknown_action
const table = text(body.table);
if (table && Object.prototype.hasOwnProperty.call(ACTION_TABLE, action) && table !== ACTION_TABLE[action]) {
  return fail(400, 'wrong_table', ACTION_TABLE[action]
    ? 'הטבלה לא מתאימה לפעולה: ' + action + ' כותבת ל-' + ACTION_TABLE[action]
    : 'לפעולה ' + action + ' לא שולחים table');
}

const errors = [];
const need = (cond, msg) => { if (!cond) errors.push(msg); };
const str = (v, max) => { const s = text(v); return s.length > max ? null : s; };

let payload = null;
let formula = {};

if (action === 'lead.create') {
  const name = str(p.name, 80);
  const email = text(p.email).toLowerCase();
  const phone = str(p.phone, 30);
  const company = str(p.company, 80);
  const interest = str(p.interest, 300);
  need(name && name.length >= 2, 'שם מלא (2–80 תווים)');
  need(email.length <= 120 && EMAIL.test(email), 'מייל תקין');
  need(phone !== null, 'טלפון עד 30 תווים');
  need(company !== null, 'שם חברה עד 80 תווים');
  need(interest && interest.length >= 2, 'במה אפשר לעזור (2–300 תווים)');
  // WF3 מקבל את אותם שמות שדות כמו הטופס שלו, ומבצע את כל הנרמול והבדיקה לכפילות
  payload = { Name: name, Email: email, Phone: phone || '', Company: company || '', Interest: interest, Source: 'App' };
} else if (action === 'order.create') {
  const c = isObj(p.customer) ? p.customer : {};
  const storeOrderId = text(p.storeOrderId);
  const email = text(c.email).toLowerCase();
  const name = str(c.name, 80);
  const phone = text(c.phone);
  const company = str(c.company, 80);
  const city = str(c.city, 60);
  const method = text(isObj(p.shipping) ? p.shipping.method : '');
  need(/^SE-\d{4,7}$/u.test(storeOrderId), 'מספר הזמנה בחנות בצורה SE-00000');
  need(name && name.length >= 2, 'שם הלקוח');
  need(email.length <= 120 && EMAIL.test(email), 'מייל הלקוח');
  need(/^[+\d][\d\s-]{6,18}$/u.test(phone), 'טלפון הלקוח');
  need(company !== null, 'שם חברה עד 80 תווים');
  need(city && city.length >= 2, 'עיר');
  need(SHIPPING.includes(method), 'שיטת משלוח (courier / locker / express)');
  const lines = Array.isArray(p.lines) ? p.lines : [];
  need(lines.length >= 1 && lines.length <= 20, 'בין שורה אחת ל-20 שורות בהזמנה');
  const merged = new Map();
  for (const l of lines.slice(0, 20)) {
    const sku = text(isObj(l) ? l.sku : '').toUpperCase();
    const qty = Number(isObj(l) ? l.qty : NaN);
    if (!/^SE-[A-Z]{2}-\d{4}$/u.test(sku) || !Number.isInteger(qty) || qty < 1 || qty > 10) { errors.push('שורה לא תקינה: מק"ט וכמות 1–10'); break; }
    merged.set(sku, (merged.get(sku) || 0) + qty);
  }
  for (const [sku, qty] of merged) if (qty > 10) errors.push('עד 10 יחידות מכל דגם (' + sku + ')');
  payload = {
    storeOrderId,
    customer: { name, email, phone, company: company || '', city },
    lines: [...merged].map(([sku, qty]) => ({ sku, qty })),
    shipping: { method },
  };
} else if (action === 'payment.confirmed') {
  const orderId = text(p.orderId);
  const email = text(p.email).toLowerCase();
  const txId = text(p.txId);
  const amount = Number(p.amount);
  const method = text(p.method);
  const installments = p.installments === undefined || p.installments === null || p.installments === '' ? 1 : Number(p.installments);
  need(/^ORD-\d{4,6}$/u.test(orderId), 'מספר הזמנה בצורה ORD-0000');
  need(email.length <= 120 && EMAIL.test(email), 'מייל הלקוח של ההזמנה');
  need(/^[A-Za-z0-9_-]{6,64}$/u.test(txId), 'מזהה עסקה (txId)');
  need(Number.isFinite(amount) && amount > 0 && amount <= 1000000, 'סכום חיובי');
  need(text(p.currency || 'ILS') === 'ILS', 'מטבע ILS בלבד');
  need(text(p.provider || 'sim') === 'sim', 'ספק סליקה: רק sim (סימולציה)');
  need(PAY_METHODS.includes(method), 'אמצעי תשלום card / bit / wallet');
  need(Number.isInteger(installments) && installments >= 1 && installments <= 36, 'מספר תשלומים 1–36');
  const providerRef = str(p.providerRef, 64);
  need(providerRef !== null, 'providerRef עד 64 תווים');
  payload = { orderId, email, txId, amount, currency: 'ILS', method, installments, providerRef: providerRef || '', provider: 'sim' };
  formula = { order: '{OrderId}=' + q(orderId), invoices: '{OrderId}=' + q(orderId) };
} else if (action === 'order.track') {
  const email = text(p.email).toLowerCase();
  const orderId = text(p.orderId);
  const storeOrderId = text(p.storeOrderId);
  need(email.length <= 120 && EMAIL.test(email), 'מייל');
  need(/^ORD-\d{4,6}$/u.test(orderId) || /^SE-\d{4,7}$/u.test(storeOrderId), 'מספר הזמנה (ORD-0000 או SE-00000)');
  payload = { email, orderId: /^ORD-\d{4,6}$/u.test(orderId) ? orderId : '', storeOrderId: /^SE-\d{4,7}$/u.test(storeOrderId) ? storeOrderId : '' };
  formula = {
    order: payload.orderId ? '{OrderId}=' + q(payload.orderId) : '{StoreOrderId}=' + q(payload.storeOrderId),
    customer: 'LOWER({Email})=' + q(email),
  };
} else if (action === 'chat') {
  const sessionId = text(p.sessionId);
  const message = typeof p.message === 'string' ? p.message.trim() : '';
  need(/^[A-Za-z0-9_-]{8,64}$/u.test(sessionId), 'מזהה שיחה');
  need(message.length >= 1 && message.length <= 500, 'הודעה באורך 1–500 תווים');
  payload = { channel: 'web', sessionId, text: message };
} else {
  return fail(400, 'unknown_action', 'פעולה לא מוכרת');
}

if (errors.length) return fail(400, 'invalid', 'חלק מהפרטים חסרים או לא תקינים: ' + errors.join('; '));

// 4. מכסה יומית לצ'אט. נספרות רק הודעות תקינות, אחרי מגבלת ה-IP. מעבר למכסה: בלי AI, והלקוח מופנה לנציג אנושי
if (action === 'chat') {
  let day;
  try { day = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); } catch (error) { day = new Date(now).toISOString().slice(0, 10); }
  store.chatDay = isObj(store.chatDay) && store.chatDay.day === day ? store.chatDay : { day, count: 0 };
  if (store.chatDay.count >= LIMITS.chatPerDay) {
    return fail(429, 'rate_limited', 'העוזר האוטומטי ענה היום על מספר השאלות המרבי. אפשר ללחוץ "נציג אנושי" ולכתוב לצוות, או לנסות שוב מחר.');
  }
  store.chatDay.count += 1;
}

return [{ json: { route: action, ip, payload, formula } }];
