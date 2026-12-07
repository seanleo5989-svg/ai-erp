/* Shon Electronics · הגדרות החיבור ל-n8n (WF13, "ה-API של האפליקציה").
   baseUrl היא כתובת השרת של החנות. היא ציבורית בכוונה: זו הכתובת שהחנות פונה אליה, כמו כל אתר מול השרת שלו.
   אין כאן סוד. ההגנות נמצאות בשרת: רשימת מקורות מורשים, מגבלת קצב, גבול אורך, וקוד צוות לחלק של הצוות (D-21).
   במסך "חיבור לשרת" במערכת הצוות אפשר להחליף אותה בדפדפן מסוים (localStorage), למשל לשרת בדיקות.
   החוזה: docs/api-contract.md */
(function (root) {
  'use strict';
  root.AIERP_API_CONFIG = Object.freeze({
    baseUrl: 'https://shonleo5989.app.n8n.cloud/webhook',
    paths: Object.freeze({ public: 'ai-erp-public', staff: 'ai-erp-staff' }),
    timeoutMs: 8000,
    chatTimeoutMs: 25000, // הצ'אט (מודל שפה) מקבל יותר זמן משאר הפעולות
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
