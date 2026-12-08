// WF10 · צומת Code "הכנת ההודעה למנהל" (Run Once for All Items).
// WF5b (המוח של בוט השירות) פתח משימה לנציג וקרא ל-WF10 בלי לחכות. כאן נבנית ההודעה שבוט המנהל שולח לבעלים.
// בהודעה: מאיפה הפנייה (טלגרם או האתר), מה הלקוח כתב (מתוך הסיכום שבמשימה), ומספר המשימה.
// לא נשלחים מייל, טלפון או מספר כרטיס: הם מוסתרים גם אם הלקוח כתב אותם בהודעה.
// Why Code: חילוץ השאלה מתוך Notes, הסתרת פרטים אישיים, escape ל-HTML של טלגרם ובדיקת קלט במקום אחד.
// הבדיקות המקומיות: tests/wf10.test.js
const input = $('פנייה שהועברה לנציג').first().json || {};
const cfg = $('הגדרות').first().json || {};
const str = (v) => (v === null || v === undefined ? '' : String(v)).trim();
// escape ל-HTML של טלגרם, ובלי תווי Markdown (* _ ` [ ]): לא בדקנו באיזה parse_mode הצומת sendAndWait שולח, אז הטקסט בטוח בשניהם
const esc = (s) => str(s).replace(/[*_`\[\]]/gu, ' ').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');

const ownerChatId = str(cfg.ownerChatId);
if (!/^-?\d{3,20}$/u.test(ownerChatId)) {
  throw new Error('חסר ownerChatId בצומת "הגדרות" של WF10 (אותו Chat ID כמו ב-WF9)');
}
const waitMinutes = Number(cfg.waitMinutes);
const wait = Number.isFinite(waitMinutes) && waitMinutes >= 1 && waitMinutes <= 1440 ? Math.round(waitMinutes) : 15;

const sessionId = str(input.sessionId);
const taskRecordId = str(input.taskRecordId);
// קלט לא תקין (למשל המשימה לא נוצרה): אין למי לענות ואין מה לעדכן. עוצרים בשקט, הלקוח כבר קיבל "העברתי לנציג"
if (!/^rec[A-Za-z0-9]{14}$/u.test(taskRecordId) || !/^[a-z]{2,8}:[A-Za-z0-9._@-]{1,100}$/u.test(sessionId)) return [];

const tg = /^tg:(-?\d{1,20})$/u.exec(sessionId);
const channel = tg ? 'telegram' : 'web';
const customerChatId = tg ? tg[1] : '';

// השאלה: השורה "הלקוח כתב:" שב-Notes של המשימה (WF5b כבר הוריד ממנה הודעות שמזכירות סיסמה או קוד)
const notes = str(input.taskNotes);
const said = (/^הלקוח כתב: (.*)$/mu.exec(notes) || [])[1] || '';
const hide = (s) => s
  .replace(/[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}/gu, '(מייל הוסתר)')
  .replace(/\d(?:[\s-]?\d){12,18}/gu, '(מספר הוסתר)')
  .replace(/(?:\+972[\s-]?|0)(?:[23489]|5\d|7\d)[\s-]?\d{3}[\s-]?\d{4}/gu, '(טלפון הוסתר)');
const question = hide(said).slice(0, 300);
const reason = (/^סיבה: (.*)$/mu.exec(notes) || [])[1] || str(input.taskTitle).replace(/^שירות: /u, '') || 'בקשה לנציג';

const where = channel === 'telegram' ? 'בוט השירות בטלגרם' : "הצ'אט באתר";
const lines = [
  '🙋 פנייה לנציג מ' + esc(where),
  'סיבה: ' + esc(reason),
  question ? 'הלקוח כתב: «' + esc(question) + '»' : 'הלקוח לא כתב שאלה (ביקש נציג).',
  'משימה: ' + esc(taskRecordId),
  '',
  channel === 'telegram'
    ? 'התשובה שתכתבו בטופס תישלח ללקוח בבוט השירות, והמשימה תסומן כבוצעה.'
    : 'הלקוח באתר, ולכן התשובה לא נשלחת אליו. היא נשמרת במשימה.',
  'אם לא תענו תוך ' + wait + ' דקות, הלקוח יקבל הודעה שנציג יחזור אליו בשעות הפעילות.',
];

return [{
  json: {
    ownerChatId,
    waitMinutes: wait,
    channel,
    customerChatId,
    sessionId,
    taskRecordId,
    taskNotes: notes,
    taskPriority: ['High', 'Normal', 'Low'].includes(str(input.taskPriority)) ? str(input.taskPriority) : 'Normal',
    lang: str(input.lang) === 'en' ? 'en' : 'he',
    question,
    message: lines.join('\n'),
  },
}];
