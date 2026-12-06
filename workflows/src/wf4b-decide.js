// WF4b · צומת Code "החלטה על התשובה" (Run Once for Each Item).
// מקבל: את תשובת המודל לתשובה אחת של ליד, או את פלט השגיאה שלו. ההקשר מגיע מ"איתור תשובות".
// מחזיר: אותו מבנה כמו הפריטים שלא עברו במודל: מצב חדש, הערה, משימה לשון, ותשובה (אם מותר).
// המודל רק מסווג ומנסח. מה קורה בפועל (מצב, משימה, אם עונים) נקבע כאן בקוד.
// בדיקות מקומיות: tests/wf4b.test.js
const ctx = $('איתור תשובות').item.json;
const cfg = $('הגדרות').first().json;
const ai = $json || {};
const text = (v) => (v == null ? '' : String(v));
const clip = (v, n) => {
  const s = text(v).replace(/\s+/gu, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const esc = (v) => text(v).replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const brand = text(cfg.brandName) || 'Shon Electronics';

function findResult(v, depth) {
  if (v == null || depth > 6) return null;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s.startsWith('{')) return null;
    try { return findResult(JSON.parse(s), depth + 1); } catch (e) { return null; }
  }
  if (Array.isArray(v)) {
    for (const x of v) { const r = findResult(x, depth + 1); if (r) return r; }
    return null;
  }
  if (typeof v === 'object') {
    if (typeof v.intent === 'string') return v;
    for (const k of Object.keys(v)) { const r = findResult(v[k], depth + 1); if (r) return r; }
  }
  return null;
}
function problemsIn(s) {
  const found = [];
  if (/(https?:\/\/|www\.)|\b[\w-]+\.(com|net|org|io|co\.il|example)\b/iu.test(s)) found.push('קישור');
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/u.test(s)) found.push('כתובת מייל');
  if (/(\+?972|\b0)\d{1,2}[-\s]?\d{3}[-\s]?\d{4}\b/u.test(s)) found.push('מספר טלפון');
  if (/<\/?[a-z!][^>]*>/iu.test(s)) found.push('HTML');
  if (/₪|ש["״]ח|שקל|\bNIS\b|\bILS\b/iu.test(s)) found.push('מחיר');
  return found;
}

const INTENTS = ['interested', 'question', 'not_interested', 'unclear'];
const LABEL = { interested: 'מעוניין/ת', question: 'שאלה', not_interested: 'לא מעוניין/ת', unclear: 'לא ברור' };
const res = ai.error ? null : findResult(ai, 0);
const notes = [];
let intent = res && INTENTS.includes(res.intent) ? res.intent : 'unclear';
if (ai.error) notes.push('המודל לא ענה: ' + clip(ai.error.message || ai.error, 120));
else if (!res) notes.push('תשובת המודל לא במבנה הצפוי');
else if (!INTENTS.includes(res.intent)) notes.push('סיווג לא מוכר: ' + clip(res.intent, 40));
const summary = res ? clip(res.summary, 300) : '';

// תשובה אוטומטית רק כשהליד מעוניין או שואל, רק לכתובת שאליה פנינו, ורק אם הטקסט עומד בכללים
let replyText = res ? text(res.reply).replace(/\r\n/gu, '\n').trim() : '';
let sendReply = ctx.canAutoReply === true && (intent === 'interested' || intent === 'question') && replyText.length > 0;
if (sendReply) {
  const bad = problemsIn(replyText);
  if (replyText.length < 20 || replyText.length > 700) { sendReply = false; notes.push('תשובת המודל באורך חריג, לא נשלחה'); }
  else if (bad.length) { sendReply = false; notes.push('בתשובת המודל יש ' + bad.join(', ') + ', לא נשלחה'); }
}

const status = intent === 'not_interested' ? 'Lost' : 'Replied';
const task = intent === 'interested'
  ? { title: `לחזור ל${ctx.name}: מעוניין/ת`, priority: 'High', dueInDays: 0 }
  : intent === 'question'
    ? { title: `לענות לשאלה של ${ctx.name}`, priority: 'Normal', dueInDays: 1 }
    : intent === 'unclear'
      ? { title: `לקרוא את התשובה של ${ctx.name}`, priority: 'Normal', dueInDays: 1 }
      : null;
if (task) task.notes = [summary && `סיכום: ${summary}`, `התשובה: ${clip(ctx.replyText, 500)}`].filter(Boolean).join('\n');

let reply = null;
if (sendReply) {
  const paras = replyText.split(/\n\s*\n/u).map((x) => x.trim()).filter(Boolean)
    .map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/gu, '<br>')}</p>`);
  reply = {
    threadId: ctx.threadId,
    messageId: ctx.lastIncomingId,
    html: [
      '<div dir="rtl" lang="he" style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;text-align:right;max-width:600px">',
      ctx.testMode ? '<p style="margin:0 0 12px;background:#fff4ce;border:1px solid #e0b400;padding:8px 12px;border-radius:6px;font-size:13px">תשובת בדיקה של סוכן המכירות.</p>' : '',
      `<p style="margin:0 0 12px">שלום ${esc(ctx.firstName || '')},</p>`.replace(' ,', ','),
      ...paras,
      `<p style="margin:16px 0 0">בברכה,<br>צוות ${esc(brand)}</p>`,
      '</div>',
    ].filter(Boolean).join('\n'),
  };
}

// ההערה נכתבת לליד לפני השליחה, ולכן כתוב "הוחלט לשלוח" ולא "נשלחה". אם השליחה נכשלת, זה נראה בהרצה ב-n8n
const noteLine = [
  `הליד ענה (${LABEL[intent]})`,
  summary.replace(/[\s.!?…]+$/u, ''),
  reply ? 'הוחלט לשלוח תשובה אוטומטית קצרה' : 'לא נשלחה תשובה אוטומטית',
  ...notes,
].filter(Boolean).join('. ');

return {
  json: Object.assign({}, ctx, {
    needsAi: false,
    intent,
    summary,
    status,
    gmailThreadId: ctx.threadId,
    task,
    reply,
    noteLine,
  }),
};
