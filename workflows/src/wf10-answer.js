// WF10 · צומת Code "בדיקת התשובה" (Run Once for All Items). רץ אחרי "שאלה למנהל וחיכוי לתשובה".
// שלוש תוצאות:
//   answered ← המנהל כתב תשובה תקינה. בטלגרם היא נשלחת ללקוח, והמשימה עוברת ל-Done עם התשובה ב-Notes
//   timeout  ← לא הייתה תשובה בזמן. בטלגרם הלקוח מקבל "נציג יחזור אליכם בשעות הפעילות", והמשימה נשארת Open בעדיפות High
//   invalid  ← התשובה ריקה, ארוכה מ-1,000 תווים, או עם רצף של 13–19 ספרות (אולי מספר כרטיס). לא נשלחת. כמו timeout
// שיחה מהאתר (web): שום דבר לא נשלח ללקוח. התשובה נשמרת רק במשימה (D-24).
// שעות הפעילות: מתוך docs/rag/07-hours-contact.md, כפי שאושרו. לא להוסיף שעות שלא כתובות שם.
// Why Code: ולידציה, בחירת נוסח לפי שפה וערוץ, ובניית Notes חדש מהקודם, במקום אחד שנבדק מקומית.
// הבדיקות המקומיות: tests/wf10.test.js
const prep = $('הכנת ההודעה למנהל').first().json || {};
const res = $input.first() ? $input.first().json || {} : {};
const str = (v) => (v === null || v === undefined ? '' : String(v));
const esc = (s) => str(s).replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
const MAX = 1000;
const he = prep.lang !== 'en';

const HOURS_HE = "ימים א'–ה' 09:00–18:00, יום ו' וערבי חג 09:00–13:00";
const HOURS_EN = 'Sunday–Thursday 09:00–18:00, Friday and holiday eves 09:00–13:00 (Israel time)';
const LATER_HE = 'עוד לא הספקנו לענות כאן. נציג יחזור אליכם בשעות הפעילות: ' + HOURS_HE + '.';
const LATER_EN = "We haven't been able to answer here yet. An agent will get back to you during our opening hours: " + HOURS_EN + '.';

const data = res.data && typeof res.data === 'object' ? res.data : null;
const got = data && typeof data.text === 'string';
const answer = got ? data.text.replace(/\r\n?/gu, '\n').trim() : '';

let outcome = 'timeout';
let reason = 'לא הייתה תשובה בזמן';
if (got) {
  if (!answer) { outcome = 'invalid'; reason = 'התשובה ריקה'; }
  else if (answer.length > MAX) { outcome = 'invalid'; reason = 'התשובה ארוכה מ-' + MAX + ' תווים'; }
  else if (/\d(?:[\s-]?\d){12,18}/u.test(answer)) { outcome = 'invalid'; reason = 'בתשובה יש רצף ספרות שנראה כמו מספר כרטיס'; }
  else { outcome = 'answered'; reason = ''; }
}

const telegram = prep.channel === 'telegram' && /^-?\d{1,20}$/u.test(str(prep.customerChatId));
let customerText = '';
if (telegram) {
  customerText = outcome === 'answered'
    ? (he ? 'תשובה מנציג של Shon Electronics:' : 'A reply from a Shon Electronics agent:') + '\n\n' + esc(answer)
    : (he ? LATER_HE : LATER_EN);
}

// התאריך בפורמט dd/mm/yyyy hh:mm, שעון ישראל (R50)
let when = '';
try {
  const d = data && data.respondedAt ? new Date(data.respondedAt) : new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  when = p.day + '/' + p.month + '/' + p.year + ' ' + p.hour + ':' + p.minute;
} catch (e) { when = ''; }

const add = outcome === 'answered'
  ? 'תשובת המנהל' + (when ? ' (' + when + ')' : '') + (telegram ? ', נשלחה ללקוח בטלגרם' : ', לא נשלחה ללקוח (שיחה מהאתר)') + ':\n' + answer
  : 'אישור מנהל' + (when ? ' (' + when + ')' : '') + ': ' + reason + '. ' + (telegram ? 'הלקוח קיבל הודעה שנציג יחזור אליו.' : 'הלקוח באתר, לא נשלחה הודעה.');
const notes = (str(prep.taskNotes).trim() ? str(prep.taskNotes).trim() + '\n\n' : '') + add;

return [{
  json: {
    outcome,
    reason,
    sendToCustomer: telegram && !!customerText,
    customerChatId: telegram ? str(prep.customerChatId) : '',
    customerText,
    taskRecordId: str(prep.taskRecordId),
    task: {
      Status: outcome === 'answered' ? 'Done' : 'Open',
      // נענתה: העדיפות נשארת כמו שהייתה. לא נענתה: High
      Priority: outcome === 'answered' ? (['High', 'Normal', 'Low'].includes(str(prep.taskPriority)) ? str(prep.taskPriority) : 'Normal') : 'High',
      Notes: notes.slice(0, 5000),
    },
  },
}];
