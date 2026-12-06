/* Shon Electronics · הגדרות החיבור ל-n8n (WF13, "ה-API של האפליקציה").
   הכתובת כאן היא ממלא מקום בכוונה: הכתובת האמיתית לא נכנסת לקוד ולא לגיט.
   מזינים אותה במערכת הצוות, במסך "חיבור ל-n8n", והיא נשמרת בדפדפן הזה בלבד (localStorage).
   כל עוד אין כתובת תקינה, החנות ומערכת הצוות עובדות במצב הדגמה מקומי. החוזה: docs/api-contract.md §5–6 */
(function (root) {
  'use strict';
  root.AIERP_API_CONFIG = Object.freeze({
    baseUrl: 'https://YOUR-N8N-INSTANCE.app.n8n.cloud/webhook',
    paths: Object.freeze({ public: 'ai-erp-public', staff: 'ai-erp-staff' }),
    timeoutMs: 8000,
    chatTimeoutMs: 25000, // הצ'אט (מודל שפה) מקבל יותר זמן משאר הפעולות
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
