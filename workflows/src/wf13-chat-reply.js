// WF13 · chat: תשובה מהמוח של סוכן השירות (WF5b), או "לא זמין".
// הקוד הזה רץ בצומת Code "תשובת הצ'אט" ב-WF13 (מצב Run Once for All Items).
// Why Code: צריך להבדיל בין תשובה אמיתית לבין שגיאה או צומת כבוי (צומת כבוי מעביר את הקלט כמו שהוא),
// ולהחזיר לאתר רק את מה שמותר: בלי פרטים פנימיים.
// החוזה מול המוח: קלט { channel:'web', sessionId, text } (sessionId בלי קידומת, המוח מוסיף 'web:'),
// פלט { reply, source, handoff, kind, sessionId }. כש-handoff=true המוח עצמו פותח משימה ב-Tasks
// (Type=Service, Channel=Store), ולכן WF13 לא פותח משימה שנייה.
// הבדיקות: tests/wf13-public.test.js.

const r = $input.first().json || {};
const reply = typeof r.reply === 'string' ? r.reply.trim() : '';
if (!reply || r.error) {
  return [{ json: { httpStatus: 503, response: { ok: false, status: 'unavailable', message: 'הצ\'אט לא זמין כרגע. אפשר להשאיר פרטים בטופס יצירת הקשר, ונחזור אליך' } } }];
}
const source = Array.isArray(r.source) ? r.source.map((s) => String(s).slice(0, 120)).slice(0, 5) : (r.source ? [String(r.source).slice(0, 120)] : []);
return [{ json: { httpStatus: 200, response: { ok: true, reply: reply.slice(0, 2000), source, handoff: r.handoff === true } } }];
