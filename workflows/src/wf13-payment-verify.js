// WF13 · payment.confirmed: אחרי כתיבת הסימון, קוראים את ההזמנה שוב וממשיכים רק אם הסימון שלנו.
// הקוד הזה רץ בצומת Code "אימות הסימון" ב-WF13 (מצב Run Once for All Items).
// Why Code: השוואת השורה הראשונה של Notes לסימון PAY:<txId>. זו אותה שיטת נעילה כמו ב-WF8:
// אם שתי הודעות תשלום הגיעו כמעט יחד, רק זו שהסימון שלה נשאר ממשיכה. השנייה מקבלת תשובת "בקליטה".
// הבדיקות המקומיות: tests/wf13-payment.test.js.

const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const decision = $('בדיקת התשלום').first().json;
const fresh = flat($input.first().json) || {};
const first = String(fresh.Notes || '').split('\n')[0].trim();
// resume = השלמת טיוטה אחרי כשל (ההזמנה כבר Paid עם הסימון שלנו). אחרת ממשיכים רק מ-New
const state = String(fresh.Status || '').trim();
const verified = first === decision.marker && (state === 'New' || (decision.resume === true && state === 'Paid'));

if (verified) return [{ json: { verified: true, httpStatus: 200, response: decision.response } }];
return [{ json: { verified: false, httpStatus: 200, response: { ok: false, status: 'rejected', reason: 'in_progress', orderId: decision.response.orderId, message: 'התשלום להזמנה הזאת כבר בקליטה. אפשר לבדוק את מצב ההזמנה בעוד דקה' } } }];
