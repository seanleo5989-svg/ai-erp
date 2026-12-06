/* נוצר אוטומטית ע"י scripts/build_proof.py */
window.AIERP_PROOF = {
 "about": "נוצר אוטומטית ע\"י scripts/build_proof.py. לא לערוך ביד.",
 "generatedAt": "2026-12-05T21:37",
 "generatedLabel": "05.12.2026 21:37",
 "brand": {
  "name": "Shon Electronics",
  "tagline": "חנות אלקטרוניקה · עסק בדוי לפרויקט לימודי"
 },
 "workflows": [
  {
   "code": "WF1",
   "name": "אימות מסמכי מס",
   "stage": "2",
   "stageTitle": "מסמכי מס",
   "kind": "ok",
   "detail": "רץ באמת ב-02.12 (הרצה 681)"
  },
  {
   "code": "WF8",
   "name": "תור הפקה",
   "stage": "2",
   "stageTitle": "מסמכי מס",
   "kind": "ok",
   "detail": "רץ באמת ב-02.12 (682–685): 3 מסמכים ב-Drive, כשל אמיתי טופל ברמה 2"
  },
  {
   "code": "WF3",
   "name": "קליטת ליד וסינון כפילויות",
   "stage": "3",
   "stageTitle": "לידים ומכירות",
   "kind": "partial",
   "detail": "נבנה 03.12, לא מפורסם · הרצה אמיתית: עוד לא"
  },
  {
   "code": "WF4a",
   "name": "סוכן מכירות: מייל ראשון",
   "stage": "3",
   "stageTitle": "לידים ומכירות",
   "kind": "partial",
   "detail": "נבנה 03.12, לא מפורסם · הרצה אמיתית במצב בדיקה: 705 (03.12)"
  },
  {
   "code": "WF4b",
   "name": "סוכן מכירות: בדיקת תשובות",
   "stage": "3",
   "stageTitle": "לידים ומכירות",
   "kind": "partial",
   "detail": "נבנה 03.12, לא מפורסם · הרצה אמיתית במצב בדיקה: 708 (04.12)"
  },
  {
   "code": "WF6",
   "name": "מדיניות ← Qdrant",
   "stage": "4",
   "stageTitle": "ידע וסוכנים (RAG)",
   "kind": "planned",
   "detail": "מתוכנן"
  },
  {
   "code": "WF7",
   "name": "מוצרים ← Qdrant",
   "stage": "4",
   "stageTitle": "ידע וסוכנים (RAG)",
   "kind": "planned",
   "detail": "מתוכנן"
  },
  {
   "code": "WF5",
   "name": "סוכן שירות לקוחות",
   "stage": "4",
   "stageTitle": "ידע וסוכנים (RAG)",
   "kind": "planned",
   "detail": "מתוכנן"
  },
  {
   "code": "WF9",
   "name": "סוכן מנהל",
   "stage": "4",
   "stageTitle": "ידע וסוכנים (RAG)",
   "kind": "planned",
   "detail": "מתוכנן"
  },
  {
   "code": "WF13",
   "name": "API לאפליקציה",
   "stage": "5",
   "stageTitle": "אפליקציה",
   "kind": "planned",
   "detail": "מתוכנן"
  },
  {
   "code": "WF-ERR",
   "name": "טיפול בשגיאות כללי",
   "stage": "2",
   "stageTitle": "מסמכי מס",
   "kind": "ok",
   "detail": "פורסם 02.12 ומחובר ל-WF1 ול-WF8"
  }
 ],
 "decisions": 17,
 "tests": [
  {
   "suite": "Node",
   "pass": 172,
   "fail": 0,
   "exit": 0
  },
  {
   "suite": "Python",
   "pass": 45,
   "fail": 0,
   "exit": 0
  }
 ],
 "testsRan": true,
 "seed": {
  "tables": {
   "Products": 30,
   "Customers": 12,
   "Leads": 16,
   "Orders": 15,
   "Tasks": 8
  },
  "records": 81,
  "sampleLeads": [
   {
    "name": "גלעד נחום",
    "company": "נחום הנדסה",
    "status": "New"
   },
   {
    "name": "רותם שלו",
    "company": "",
    "status": "New"
   },
   {
    "name": "אורי קפלן",
    "company": "קפלן ושות'",
    "status": "New"
   }
  ]
 }
};
