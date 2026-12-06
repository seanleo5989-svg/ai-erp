// WF13 · lead.create: תשובה לאתר לפי מה ש-WF3 החזיר.
// הקוד הזה רץ בצומת Code "תשובת ליד" ב-WF13 (מצב Run Once for All Items).
// Why Code: WF3 מחזיר שתי צורות (נשמר / נדחה), ולפעמים שגיאה. התשובה לאתר אחידה וקצרה, בלי פרטים פנימיים.
// הבדיקות: tests/wf13-public.test.js.

const r = $input.first().json || {};
let out;
if (r.ok === true && r.isDuplicate) {
  out = { httpStatus: 200, response: { ok: true, status: 'duplicate', message: 'הפרטים כבר אצלנו. עדכנו את הפנייה, ונחזור אליך בהקדם' } };
} else if (r.ok === true) {
  out = { httpStatus: 200, response: { ok: true, status: 'new', message: 'קיבלנו, תודה. נחזור אליך בהקדם' } };
} else if (r.ok === false) {
  out = { httpStatus: 200, response: { ok: false, status: 'invalid', message: 'חלק מהפרטים לא תקינים. בדקו את המייל והטלפון ונסו שוב' } };
} else {
  out = { httpStatus: 503, response: { ok: false, status: 'unavailable', message: 'לא הצלחנו לשמור את הפנייה כרגע. נסו שוב בעוד רגע' } };
}
return [{ json: out }];
