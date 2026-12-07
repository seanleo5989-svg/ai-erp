// WF13 · כשל בשמירה ל-Airtable: תשובת שגיאה קצרה בעברית, ורשומה ל-ErrorLog.
// הקוד הזה רץ בשני צמתי Code: "כשל בשמירה (אתר)" ו"כשל בשמירה (צוות)" (מצב Run Once for All Items).
// כל 11 צמתי הכתיבה (Airtable create/update) מוגדרים: Retry On Fail, 2 ניסיונות בהפרש 2 שניות,
// ו-On Error = Continue (using error output). היציאה האדומה שלהם מגיעה לכאן רק אחרי שגם הניסיון השני נכשל.
// Why Code: לזהות איזה צומת נכשל ($prevNode), לקצר את הודעת השגיאה, ולהחזיר ללקוח הודעה בלי פרטים פנימיים.
// הבדיקות המקומיות: tests/wf13-write-error.test.js.
//
// פלט: פריט אחד: httpStatus 503, response לתשובה ({ ok:false, status:'unavailable', error:'write_failed', message }),
// ו-errorLog לצומת "רישום הכשל ב-ErrorLog". ניסיון חוזר מהדפדפן בטוח: הזמנה עם אותו SE לא נוצרת פעמיים,
// תשלום עם אותו txId לא נרשם פעמיים, וטיוטה שחסרה אחרי Paid נוצרת בניסיון הבא (wf13-payment.js).

const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();
const pick = (name) => {
  try {
    const j = $(name).first().json;
    return j && typeof j === 'object' ? j : null;
  } catch (e) {
    return null;
  }
};

const STAFF_NODES = ['טיוטת מסמך ידנית', 'עדכון סטטוס ההזמנה', 'טיוטה מאישור תשלום ידני', 'עדכון משימה'];
const prev = typeof $prevNode !== 'undefined' && $prevNode ? text($prevNode.name) : '';
const failedNode = prev || 'לא ידוע';
const publicReq = pick('בדיקת הבקשה');
const staffReq = pick('בדיקת בקשת צוות');
const staff = STAFF_NODES.includes(prev) || (!publicReq && !!staffReq);
const req = (staff ? staffReq : publicReq) || {};
const payload = req.payload && typeof req.payload === 'object' ? req.payload : {};
const action = text(req.route) || 'לא ידוע';

// מזהה לבדיקה: מספר הזמנה, מספר SE מהחנות, או רשומה. בלי מייל ובלי טלפון
const computed = pick('חישוב ההזמנה');
const draft = payload.draft && typeof payload.draft === 'object' ? payload.draft : {};
const ref = text(payload.orderId) || text(computed && computed.order && computed.order.OrderId)
  || text(draft.OrderId) || text(payload.storeOrderId) || text(payload.recordId) || '';

// הודעת השגיאה המקורית נשמרת רק ב-ErrorLog (פנימי), מקוצרת
const item = ($input.first() || {}).json || {};
const err = item.error;
const detail = text(typeof err === 'string' ? err : (err && (err.message || err.description)) || item.message || 'שגיאה בלי פירוט')
  .replace(/\s+/gu, ' ')
  .slice(0, 300);
const execId = typeof $execution !== 'undefined' && $execution ? text($execution.id) : '';

const PUBLIC_MESSAGES = {
  'order.create': 'לא הצלחנו לשמור את ההזמנה במערכת כרגע. היא שמורה אצלך בדפדפן, ותישלח שוב אוטומטית.',
  'payment.confirmed': 'לא הצלחנו לרשום את התשלום במערכת כרגע. לא מחייבים שוב: הרישום יישלח שוב אוטומטית.',
};
const message = staff
  ? 'השמירה ב-Airtable נכשלה גם בניסיון השני. אפשר לנסות שוב בעוד דקה. אם זה חוזר, הפרטים ב-ErrorLog.'
  : PUBLIC_MESSAGES[action] || 'לא הצלחנו לשמור את הבקשה כרגע. אפשר לנסות שוב בעוד דקה.';

const response = { ok: false, status: 'unavailable', error: 'write_failed', message };
// לצוות מותר לראות באיזה שלב זה נכשל. ללקוח לא
if (staff) response.step = failedNode;

return [{
  json: {
    httpStatus: 503,
    response,
    errorLog: {
      Summary: 'כשל בשמירה ל-Airtable: ' + failedNode,
      Workflow: 'WF13 API לאפליקציה',
      Node: failedNode,
      Message: 'פעולה: ' + action + '. ' + detail + (execId ? ' (הרצה ' + execId + ')' : ''),
      RecordRef: ref,
      Severity: 'High',
      Status: 'Open',
    },
  },
}];
