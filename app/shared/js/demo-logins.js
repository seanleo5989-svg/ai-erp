/* Shon Electronics · כניסה מהירה להדגמה (לבודקי הפרויקט).
   אלה חשבונות ההצגה מ-docs/front-guide.md, פרק "חשבונות להצגה". הם כבר כתובים שם בגלוי,
   ולא משמשים בשום מקום אחר. בנתוני המערכת עצמם (store-data.js) נשמרת רק טביעת סיסמה (PBKDF2).
   הכפתור ממלא את הטופס ושולח אותו, כך שהכניסה עוברת את אותה בדיקה כמו כניסה רגילה.
   מה החשבונות האלה פותחים: רק את נתוני הדוגמה שבדפדפן של מי שנכנס. הפעולות מול n8n
   דורשות מפתח צוות נפרד, שלא נמצא בקוד ולא באתר. */
(function (root) {
  'use strict';
  root.SE_DEMO_LOGINS = Object.freeze({
    staff: Object.freeze([
      Object.freeze({ username: 'manager', password: 'Manager#2026', label: 'מנהל/ת חנות', about: 'כל המסכים' }),
      Object.freeze({ username: 'sales', password: 'Sales#2026', label: 'מכירות ושירות', about: 'הזמנות, לקוחות ופניות' }),
      Object.freeze({ username: 'warehouse', password: 'Warehouse#2026', label: 'מחסן ומשלוחים', about: 'אריזה ומשלוח' }),
    ]),
    customer: Object.freeze({ email: 'noa.levi@example.com', password: 'Customer#2026', label: 'נועה לוי', about: 'לקוחת דוגמה עם שתי הזמנות' }),
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
