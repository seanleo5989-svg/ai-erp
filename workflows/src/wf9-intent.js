// WF9 · צומת Code "פענוח הכוונה" (Run Once for All Items).
// מקבל: את תשובת המודל לטקסט חופשי של המנהל, או את פלט השגיאה שלו. ההקשר מגיע מ"שומר ונתב".
// המודל רק בוחר פקודה מרשימה סגורה. הוא לא רואה נתונים ולא מחשב מספרים: את זה עושה "חישוב הדוח".
// כל תשובה אחרת (לא ברור, מבנה לא צפוי, המודל נפל) ← "לא הבנתי" עם התפריט.
// הבדיקות המקומיות: tests/wf9-guard.test.js
const ctx = $('שומר ונתב').first().json;
const ai = ($input.first() || { json: {} }).json || {};
const text = (v) => (v === null || v === undefined ? '' : String(v));
const COMMANDS = ['today', 'revenue', 'open', 'debts', 'leads', 'tasks', 'errors', 'orders'];

// כמו ב-WF4b: התשובה של Responses API עטופה בכמה שכבות, לפעמים כמחרוזת JSON (ואפילו מחרוזת בתוך מחרוזת)
function findResult(v, depth) {
  if (v === null || v === undefined || depth > 8) return null;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s.startsWith('{') && !s.startsWith('"')) return null;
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

// הגנה כפולה: לפה מגיעים רק מהבעלים. אם לא, לא ממשיכים בכלל
if (ctx.mode !== 'owner') return [];

const res = ai.error ? null : findResult(ai, 0);
const intent = res ? text(res.intent) : '';
if (COMMANDS.includes(intent)) {
  return [{ json: { ...ctx, route: 'report', command: intent, source: 'ai', note: 'המודל סיווג: ' + intent } }];
}
if (intent === 'menu') {
  return [{ json: { ...ctx, route: 'reply', replyText: ctx.menuText, note: 'המודל סיווג: menu' } }];
}
const why = ai.error ? 'המודל לא ענה: ' + text(ai.error.message || ai.error).slice(0, 120)
  : !res ? 'תשובת המודל לא במבנה הצפוי'
  : 'המודל סיווג: ' + (intent || 'ריק');
return [{ json: { ...ctx, route: 'reply', replyText: ctx.fallbackText, note: why } }];
