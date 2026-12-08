// WF5b · צומת Code "בדיקת ההזמנה" (Run Once for All Items). מציג הזמנה רק כשהמייל ומספר ההזמנה שייכים לאותו לקוח.
// לפניו שני חיפושים ב-Airtable: הלקוח לפי המייל, וההזמנה לפי OrderId או StoreOrderId.
//   יש התאמה  ← סטטוס, תאריך, סכום ומוצרים. בלי שם, כתובת או טלפון
//   אין התאמה ← אותה תשובה כללית תמיד, כדי לא לגלות אם המייל או ההזמנה קיימים. אחרי 3 ניסיונות: הצעה לנציג
//   5 ניסיונות ← "שומר סף" עוצר את הבדיקה לחצי שעה
// Why Code: ההשוואה בין שתי טבלאות, ספירת הניסיונות בין הודעות ($getWorkflowStaticData) והתשובה האחידה.
// הבדיקות המקומיות: tests/wf5-order.test.js
const cfg = $('הגדרות').first().json || {};
const g = $('שומר סף').first().json;
const str = (v) => (v === null || v === undefined ? '' : String(v));
const num = (v, d, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : d;
};
const FAIL_LIMIT = num(cfg.orderFailLimit, 3, 1, 20);
const he = g.lang !== 'en';

// Airtable 2.2 מחזיר { id, createdTime, fields }. בהרצת בדיקה עם נתונים מוצמדים אפשר גם שדות שטוחים
const flat = (it) => {
  const j = (it && it.json) || {};
  if (j.error) return { error: str(j.error.message || j.error) };
  return j.fields && typeof j.fields === 'object' ? { id: j.id, ...j.fields } : j;
};
const customers = $('חיפוש הלקוח').all().map(flat);
const orders = $input.all().map(flat);
const failed = customers.some((c) => c.error) || orders.some((o) => o.error);

const store = $getWorkflowStaticData('global');
const sessions = store.sessions || (store.sessions = {});
const st = sessions[g.sessionId] || (sessions[g.sessionId] = { hits: [], seen: Date.now() });

if (failed) {
  return [{ json: { ...g, kind: 'error', reply: he ? 'יש תקלה זמנית בבדיקת ההזמנה. אפשר לנסות שוב בעוד כמה דקות, או לכתוב /human לנציג.' : 'Order lookup has a temporary problem. Please try again in a few minutes, or type /human for an agent.' } }];
}

const customer = customers.find((c) => str(c.CustomerId) && str(c.Email).trim().toLowerCase() === g.email);
const order = orders.find((o) => str(o.CustomerId) && (str(o.OrderId).toUpperCase() === g.orderId || str(o.StoreOrderId).toUpperCase() === g.orderId));
const match = Boolean(customer && order && str(customer.CustomerId) === str(order.CustomerId));

if (!match) {
  st.orderFails = (st.orderFails || 0) + 1;
  st.orderFailAt = Date.now();
  const offer = st.orderFails >= FAIL_LIMIT;
  let reply = he ? 'לא מצאנו הזמנה עם הפרטים האלה. כדאי לבדוק את המספר במייל האישור.' : "We couldn't find an order with these details. Please check the number in the confirmation email.";
  if (offer) reply += he ? '\nלא הצלחנו לאמת אחרי כמה ניסיונות. להעביר לנציג?' : "\nWe couldn't verify it after several tries. Shall I pass you to an agent?";
  return [{ json: { ...g, kind: 'order_fail', reply, offer, offerReason: offer ? 'לא הצלחנו לאמת הזמנה' : '', orderFails: st.orderFails } }];
}

st.orderFails = 0;
st.lastOrderId = str(order.StoreOrderId) || str(order.OrderId); // הזמנה מאומתת. "תשובה סופית" מצרפת אותה למשימה לנציג
const STATUS = {
  New: ['התקבלה', 'received'],
  Paid: ['שולמה', 'paid'],
  Shipped: ['נשלחה', 'shipped'],
  Delivered: ['נמסרה', 'delivered'],
  Cancelled: ['בוטלה', 'cancelled'],
  Refunded: ['הכסף הוחזר', 'refunded'],
};
const status = STATUS[str(order.Status)] ? STATUS[str(order.Status)][he ? 0 : 1] : str(order.Status) || (he ? 'לא ידוע' : 'unknown');
const d = /^(\d{4})-(\d{2})-(\d{2})/u.exec(str(order.OrderDate));
const date = d ? d[3] + '/' + d[2] + '/' + d[1] : ''; // R50: dd/mm/yyyy
const total = Number(order.Total);
const money = Number.isFinite(total) ? Math.round(total).toString().replace(/\B(?=(\d{3})+(?!\d))/gu, ',') + ' ₪' : '';
const shownId = str(order.StoreOrderId) || str(order.OrderId);
const lines = [he ? 'מצאנו את ההזמנה ' + shownId + ' ✅' : 'We found order ' + shownId + ' ✅', (he ? 'סטטוס: ' : 'Status: ') + status];
if (date) lines.push((he ? 'תאריך הזמנה: ' : 'Order date: ') + date);
if (money) lines.push((he ? 'סכום: ' : 'Total: ') + money);
if (str(order.Lines)) lines.push((he ? 'מוצרים: ' : 'Items: ') + str(order.Lines).replace(/[<>]/gu, ' ').slice(0, 300));
lines.push(he ? 'אפשר לשאול כאן על משלוח, החזרה או אחריות להזמנה הזאת.' : 'You can ask here about shipping, returns or warranty for this order.');
return [{ json: { ...g, kind: 'order_ok', reply: lines.join('\n'), source: 'Orders', orderStatus: str(order.Status) } }];
