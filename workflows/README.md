# workflows

ייצואי JSON של ה-workflows ב-n8n, בלי מזהים של החשבון ובלי פרטי התחברות. התוכנית המלאה: [docs/workflows.md](../docs/workflows.md).

| קובץ | workflow | צמתים | יוצא |
|---|---|---|---|
| [WF1.json](WF1.json) | WF1 · אימות מסמכי מס | 20 | 02.12.2026 |
| [WF8.json](WF8.json) | WF8 · תור הפקה | 40 | 02.12.2026 |
| [WF-ERR.json](WF-ERR.json) | WF-ERR · טיפול בשגיאות | 7 | 02.12.2026 |
| [WF3.json](WF3.json) | WF3 · קליטת לידים וכפילויות | 24 | 03.12.2026 |
| [WF4a.json](WF4a.json) | WF4a · סוכן מכירות: מייל ראשון | 18 | 03.12.2026 |
| [WF4b.json](WF4b.json) | WF4b · סוכן מכירות: בדיקת תשובות | 22 | 03.12.2026 |
| `src/` | קוד שרץ בתוך צמתים, ונבדק מקומית (`wf1-rules.js`, `wf3-rules.js`, `wf4a-prepare.js`, `wf4a-compose.js`, `wf4b-replies.js`, `wf4b-decide.js`) | | |

הקוד בצמתי Code זהה לקבצים ב-`src/`: "בדיקת כללים" ב-WF1, "בדיקת הליד" ב-WF3, "הכנת הפנייה" ו"בניית המייל" ב-WF4a, "איתור תשובות" ו"החלטה על התשובה" ב-WF4b. `export_workflows.py check` נכשל אם הם שונים.

## מה הוחלף בייצוא

| במקור | בקובץ | מה עושים אחרי ייבוא |
|---|---|---|
| מזהה base של Airtable | `appXXXXXXXXXXXXXX` | בוחרים את הבסיס מהרשימה |
| מזהי טבלאות | `tblXXXXXXXXXXXXXX` | בוחרים טבלה לפי השם שליד (`cachedResultName`: Invoices, Customers…) |
| מזהי workflows של הפרויקט | `WF8_WORKFLOW_ID`, `WF_ERR_WORKFLOW_ID` | בוחרים את WF8 בצומת "הפעלת תור ההפקה", ואת WF-ERR בהגדרות (Error Workflow) של WF1, WF8, WF3, WF4a ו-WF4b |
| כתובת ה-n8n | `YOUR-N8N-INSTANCE.app.n8n.cloud` | מחליפים בכתובת שלכם (צומת "רישום ב-ErrorLog" ב-WF8 וב-WF3) |
| פרטי התחברות | רק השם, בלי id | מחברים Airtable, Google Drive, PDF.co, Gmail ו-OpenAI |
| כתובת הבדיקה של סוכן המכירות (`testRecipient` בצומת "הגדרות" של WF4a ו-WF4b) | ריק | ממלאים תיבה שלכם, **שונה מהשולח**. בלי כתובת WF4a נעצר לפני ה-AI ולא שולח (D-17) |

כל ה-workflows מיובאים **לא מפורסמים**, ובלי נתוני בדיקה (`pinData` ריק).

## איך מייצאים מחדש

1. מורידים מ-n8n (בתפריט "…" של ה-workflow: Download) לתיקייה **מחוץ לריפו**. הקובץ הגולמי מכיל מזהים של החשבון.
2. מריצים מתוך `ai-erp`:
   ```bash
   python scripts/export_workflows.py clean <התיקייה>          # כל מה שבתיקייה
   python scripts/export_workflows.py clean <התיקייה> WF3      # רק WF3
   ```
   שמים בתיקייה גם את WF-ERR, כדי שהמזהה שלו יוחלף ב-`WF_ERR_WORKFLOW_ID`.
3. הבדיקה רצה בסוף מעצמה. בדיקה בלבד: `python scripts/export_workflows.py check` (קוד 0 = תקין).

## איך מייבאים

ב-n8n: Create workflow, ואז "…" > Import from File. אחר כך עוברים על הטבלה למעלה.
