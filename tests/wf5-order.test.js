// בדיקות מקומיות לבדיקת ההזמנה, לתשובה הסופית (מצב שיחה ומשימה לנציג) ולדלת של טלגרם (WF5 ו-WF5b).
// הרצה:  node --test --test-isolation=none "tests/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'workflows', 'src');
const ORDER = fs.readFileSync(path.join(SRC, 'wf5-order.js'), 'utf8');
const FINISH = fs.readFileSync(path.join(SRC, 'wf5-finish.js'), 'utf8');
const TELEGRAM = fs.readFileSync(path.join(SRC, 'wf5-telegram.js'), 'utf8');
const SETTINGS = { orderFailLimit: 3, noInfoLimit: 3 };
const GUARD = { sessionId: 'tg:1001', channel: 'telegram', lang: 'he', text: 'SE-10231 noa.levi@example.com', route: 'order', kind: 'order_lookup', email: 'noa.levi@example.com', orderId: 'SE-10231', reply: '', handoff: false, warning: '' };

function run(code, nodes, input, store = {}) {
  const $ = (name) => {
    if (!(name in nodes)) throw new Error('No execution data for node ' + name);
    const items = nodes[name].map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  const items = (input || []).map((json) => ({ json }));
  const $input = { first: () => items[0], all: () => items };
  return new Function('$', '$input', '$getWorkflowStaticData', code)($, $input, () => store).map((i) => i.json);
}
// Airtable 2.2 מחזיר רשומה מקוננת
const rec = (fields) => ({ id: 'rec' + Math.random().toString(36).slice(2, 10), createdTime: '2026-12-06T08:00:00.000Z', fields });
const NOA = rec({ CustomerId: 'CUST-0001', Email: 'noa.levi@example.com', Name: 'נועה לוי' });
const ORDER_1 = rec({ OrderId: 'ORD-0001', StoreOrderId: 'SE-10231', CustomerId: 'CUST-0001', Status: 'Shipped', OrderDate: '2026-11-20', Total: 1790, Lines: 'SE-AU-3001 × 1 · 1,790 ₪' });
const ORDER_OTHER = rec({ OrderId: 'ORD-0002', StoreOrderId: 'SE-10232', CustomerId: 'CUST-0002', Status: 'Paid', OrderDate: '2026-11-21', Total: 990 });

const order = (customers, orders, store, guard = GUARD) => run(ORDER, { 'הגדרות': [SETTINGS], 'שומר סף': [guard], 'חיפוש הלקוח': customers }, orders, store)[0];

test('מייל ומספר של אותו לקוח: מציגים סטטוס, תאריך, סכום ומוצרים, בלי שם', () => {
  const r = order([NOA], [ORDER_1]);
  assert.equal(r.kind, 'order_ok');
  assert.match(r.reply, /מצאנו את ההזמנה SE-10231/u);
  assert.match(r.reply, /סטטוס: נשלחה/u);
  assert.match(r.reply, /תאריך הזמנה: 20\.11\.2026/u);
  assert.match(r.reply, /סכום: 1,790 ₪/u);
  assert.ok(!r.reply.includes('נועה'));
});

test('מספר הזמנה של לקוח אחר: תשובה כללית, בלי לגלות שההזמנה קיימת', () => {
  const r = order([NOA], [ORDER_OTHER], {}, { ...GUARD, orderId: 'SE-10232' });
  assert.equal(r.kind, 'order_fail');
  assert.equal(r.reply, 'לא מצאנו הזמנה עם הפרטים האלה. כדאי לבדוק את המספר במייל האישור.');
  assert.ok(!r.reply.includes('990'));
});

test('מייל שלא קיים, או הזמנה שלא קיימת: אותה תשובה בדיוק', () => {
  const a = order([{}], [ORDER_1], {}).reply;
  const b = order([NOA], [{}], {}).reply;
  const c = order([NOA], [ORDER_OTHER], {}, { ...GUARD, orderId: 'SE-10232' }).reply;
  assert.equal(a, b);
  assert.equal(b, c);
});

test('אחרי 3 כישלונות באותה שיחה: הצעה לנציג', () => {
  const store = {};
  order([{}], [{}], store);
  order([{}], [{}], store);
  const third = order([{}], [{}], store);
  assert.equal(third.offer, true);
  assert.match(third.reply, /להעביר לנציג\?$/u);
  assert.equal(store.sessions['tg:1001'].orderFails, 3);
  order([NOA], [ORDER_1], store);
  assert.equal(store.sessions['tg:1001'].orderFails, 0, 'הצלחה מאפסת');
  assert.equal(store.sessions['tg:1001'].lastOrderId, 'SE-10231', 'הזמנה מאומתת נשמרת למשימה לנציג');
});

test('שגיאה ב-Airtable: הודעת תקלה, לא "לא מצאנו"', () => {
  const r = order([{ error: { message: 'NOT_AUTHORIZED' } }], [{}]);
  assert.equal(r.kind, 'error');
  assert.match(r.reply, /תקלה זמנית/u);
});

test('שדות שטוחים (נתונים מוצמדים) עובדים כמו רשומה מקוננת', () => {
  assert.equal(order([NOA.fields], [ORDER_1.fields]).kind, 'order_ok');
});

const finish = (items, store, guard) => run(FINISH, { 'הגדרות': [SETTINGS], 'שומר סף': [guard || items[0]] }, items, store);

test('תשובה רגילה: החוזה { reply, source, handoff } בלי משימה', () => {
  const [r] = finish([{ sessionId: 'tg:1001', channel: 'telegram', lang: 'he', reply: 'משלוח 2–4 ימים.\n\n📄 לפי: משלוחים', source: 'POL-SHIPPING', kind: 'answer', handoff: false }]);
  assert.deepEqual({ reply: r.reply, source: r.source, handoff: r.handoff, task: r.task }, { reply: 'משלוח 2–4 ימים.\n\n📄 לפי: משלוחים', source: 'POL-SHIPPING', handoff: false, task: null });
});

test('אזהרת כרטיס נוספת בראש התשובה', () => {
  const [r] = finish([{ sessionId: 'tg:1001', lang: 'he', reply: 'תשובה', kind: 'answer', warning: '⚠️ לא שולחים כאן מספרי כרטיס.' }]);
  assert.match(r.reply, /^⚠️ לא שולחים כאן מספרי כרטיס\.\n\nתשובה$/u);
});

test('העברה לנציג: משימה Type=Service, Channel=Telegram, תקציר קצר עם הכרטיס המוסתר', () => {
  const [r] = finish([{ sessionId: 'tg:1001', channel: 'telegram', lang: 'he', text: 'אני כועס, הכרטיס [מספר הוסתר] חויב פעמיים', reply: 'מצטערים לשמוע...', kind: 'handoff', handoff: true, handoffReason: 'לקוח לא מרוצה', priority: 'High' }]);
  assert.equal(r.handoff, true);
  assert.equal(r.task.title, 'שירות: לקוח לא מרוצה');
  assert.equal(r.task.type, 'Service');
  assert.equal(r.task.channel, 'Telegram');
  assert.equal(r.task.priority, 'High');
  assert.equal(r.task.relatedId, 'tg:1001');
  assert.match(r.task.notes, /^סיבה: לקוח לא מרוצה\nשיחה: tg:1001\nהלקוח כתב: /u);
  assert.match(r.task.notes, /\[מספר הוסתר\]/u);
});

test("משימה מהצ'אט בחנות: Channel=Store. הודעה עם סיסמה לא נכנסת ל-Notes, ותקציר עד 140 תווים", () => {
  const [web] = finish([{ sessionId: 'web:abc', channel: 'web', lang: 'he', text: 'א'.repeat(400), reply: 'x', kind: 'handoff', handoff: true, handoffReason: 'בקשה לנציג' }]);
  assert.equal(web.task.channel, 'Store');
  assert.ok(web.task.notes.length < 220);
  const [pw] = finish([{ sessionId: 'web:abc', channel: 'web', lang: 'he', text: 'הסיסמה שלי היא Aa123456, תעבירו לנציג', reply: 'x', kind: 'handoff', handoff: true, handoffReason: 'בקשה לנציג' }]);
  assert.ok(!pw.task.notes.includes('Aa123456'));
});

test('הזמנה שאומתה בשיחה נכנסת ל-RelatedId. מספר שלא אומת רק ב-Notes', () => {
  const store = { sessions: { 'tg:1001': { hits: [], seen: 1, lastOrderId: 'SE-10231' } } };
  const [a] = finish([{ sessionId: 'tg:1001', channel: 'telegram', lang: 'he', text: 'נציג', reply: 'x', kind: 'handoff', handoff: true, handoffReason: 'בקשה לנציג' }], store);
  assert.equal(a.task.relatedId, 'SE-10231');
  const store2 = { sessions: { 'tg:1001': { hits: [], seen: 1, order: { orderId: 'SE-99999', at: 1 } } } };
  const [b] = finish([{ sessionId: 'tg:1001', channel: 'telegram', lang: 'he', text: 'נציג', reply: 'x', kind: 'handoff', handoff: true, handoffReason: 'בקשה לנציג' }], store2);
  assert.equal(b.task.relatedId, 'tg:1001');
  assert.match(b.task.notes, /לא אומת\): SE-99999/u);
});

test('3 פעמים "אין מידע" ברצף באותה שיחה: העברה לנציג אוטומטית', () => {
  const store = { sessions: { 'tg:1001': { hits: [], seen: 1 } } };
  const noinfo = { sessionId: 'tg:1001', channel: 'telegram', lang: 'he', text: 'שאלה', reply: 'אין לי מידע מדויק על זה. להעביר לנציג?', kind: 'noinfo', offer: true, offerReason: 'שאלה שאין עליה מידע במדיניות' };
  assert.equal(finish([noinfo], store)[0].handoff, false);
  assert.ok(store.sessions['tg:1001'].offer, 'ההצעה נשמרת להודעה הבאה');
  assert.equal(finish([noinfo], store)[0].handoff, false);
  const third = finish([noinfo], store)[0];
  assert.equal(third.handoff, true);
  assert.match(third.reply, /העברנו את השיחה לנציג אנושי/u);
  assert.match(third.task.title, /^שירות: 3 תשובות ברצף בלי מידע/u);
  assert.equal(store.sessions['tg:1001'].offer, undefined);
});

test('תשובה עם מקור מאפסת את ספירת "אין מידע"', () => {
  const store = { sessions: { 'tg:1001': { hits: [], seen: 1, noInfo: 2 } } };
  finish([{ sessionId: 'tg:1001', lang: 'he', reply: 'x', kind: 'answer' }], store);
  assert.equal(store.sessions['tg:1001'].noInfo, 0);
});

test('אחרי מחיקת הזיכרון (פריט בלי reply): התשובה נלקחת מ"שומר סף"', () => {
  const guard = { sessionId: 'tg:1001', channel: 'telegram', lang: 'he', reply: 'השיחה התחילה מחדש ✅', kind: 'reset', route: 'reset' };
  const [r] = run(FINISH, { 'הגדרות': [SETTINGS], 'שומר סף': [guard] }, [{ success: true }], {});
  assert.equal(r.reply, 'השיחה התחילה מחדש ✅');
  assert.equal(r.sessionId, 'tg:1001');
});

const telegram = (updates) => run(TELEGRAM, {}, updates);
const update = (message) => ({ update_id: 1, message: { message_id: 1, date: 1765000000, from: { id: 42, is_bot: false, first_name: 'לקוח' }, chat: { id: 42, type: 'private' }, ...message } });

test('טלגרם: שיחה פרטית עם טקסט ← מזהה tg:<chat id>', () => {
  const [r] = telegram([update({ text: 'מה זמני המשלוח?' })]);
  assert.deepEqual(r, { chatId: '42', sessionId: 'tg:42', channel: 'telegram', text: 'מה זמני המשלוח?', nonText: false, isStart: false });
  assert.equal(telegram([update({ text: '/start' })])[0].isStart, true);
});

test('טלגרם: קבוצה, ערוץ ובוט אחר ← בלי תשובה', () => {
  assert.equal(telegram([update({ text: 'שלום', chat: { id: -100, type: 'group' } })]).length, 0);
  assert.equal(telegram([update({ text: 'שלום', chat: { id: -100, type: 'supergroup' } })]).length, 0);
  assert.equal(telegram([update({ text: 'שלום', from: { id: 9, is_bot: true } })]).length, 0);
  assert.equal(telegram([{ update_id: 2, edited_message: { text: 'x' } }]).length, 0);
});

test('טלגרם: תמונה או קול ← טקסט ריק למוח, שיענה "רק בטקסט"', () => {
  const [r] = telegram([update({ photo: [{ file_id: 'x' }] })]);
  assert.equal(r.text, '');
  assert.equal(r.nonText, true);
});
