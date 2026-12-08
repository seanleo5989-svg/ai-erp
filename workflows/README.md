# workflows

13 ה-workflows של n8n כקובצי JSON, בלי מזהים של החשבון ובלי פרטי התחברות. מה כל אחד עושה: [docs/workflows.md](../docs/workflows.md). תמונה של כל קנבס: [docs/screenshots](../docs/screenshots/README.md).

## מה יש כאן

| קובץ | workflow | צמתים |
|---|---|---|
| [WF13.json](WF13.json) | WF13 · ה-API של האפליקציה (החנות, הצ'אט וה-CRM) | 67 |
| [WF3.json](WF3.json) | WF3 · קליטת ליד וסינון כפילויות | 24 |
| [WF4a.json](WF4a.json) | WF4a · סוכן מכירות: מייל ראשון | 18 |
| [WF4b.json](WF4b.json) | WF4b · סוכן מכירות: בדיקת תשובות | 22 |
| [WF1.json](WF1.json) | WF1 · אימות מסמכי מס | 20 |
| [WF8.json](WF8.json) | WF8 · תור הפקה (PDF ושמירה ב-Drive) | 40 |
| [WF5.json](WF5.json) | WF5 · בוט שירות לקוחות בטלגרם | 11 |
| [WF5b.json](WF5b.json) | WF5b · המוח של בוט השירות (גם לצ'אט באתר) | 31 |
| [WF10.json](WF10.json) | WF10 · אישור מנהל לפנייה לנציג | 11 |
| [WF6.json](WF6.json) | WF6 · העלאת המדיניות למאגר הידע (Qdrant) | 14 |
| [WF7.json](WF7.json) | WF7 · העלאת המוצרים למאגר הידע (Qdrant) | 19 |
| [WF9.json](WF9.json) | WF9 · בוט מנהל בטלגרם | 23 |
| [WF-ERR.json](WF-ERR.json) | WF-ERR · טיפול בשגיאות | 9 |
| `src/*.js` | הקוד של צמתי ה-Code. לכל קובץ יש בדיקות ב-`tests/` | |
| `src/*.sdk.template.js` | WF5, WF5b, WF6, WF7, WF9, WF10 ו-WF13 כקוד SDK של n8n (תבנית שהקוד מ-`src/` נכנס אליה) | |

מספר הצמתים כולל את פתקי ההסבר שעל הקנבס. בצילומים ב-[docs/screenshots](../docs/screenshots/README.md) מוסתר, כמו בייצוא, מזהה ה-workflow שמתחת לצמתי "Execute Workflow".

**קוד במקום אחד.** הקוד של כל צומת Code נכתב כקובץ ב-`src/` ונבדק מקומית. בכל 13 הקבצים הוא זהה לקובץ, ו-`python scripts/export_workflows.py check` נכשל אם יש הבדל. את ה-workflows שנבנו ב-SDK אפשר גם לבנות מחדש מהתבנית:

```bash
python scripts/build_wf5.py     # WF5 + WF5b
python scripts/build_wf6.py
python scripts/build_wf7.py
python scripts/build_wf9.py
python scripts/build_wf10.py
python scripts/build_wf13.py
```

הפלט (`workflows/src/*.sdk.js`) נוצר מחוץ לגיט, ונטען ל-n8n דרך ה-SDK של n8n. מזהי הבסיס, הטבלאות ופרטי ההתחברות נלקחים מ-`config/n8n.local.json` (מחוץ לגיט, לפי `config/n8n.example.json`). בלי הקובץ נשארים ממלאי מקום, ובוחרים אותם ב-n8n אחרי היצירה.

## מה הוחלף בייצוא

| במקור | בקובץ | מה עושים אחרי ייבוא |
|---|---|---|
| מזהה base של Airtable | `appXXXXXXXXXXXXXX` | בוחרים את הבסיס מהרשימה |
| מזהי טבלאות | `tblXXXXXXXXXXXXXX` | בוחרים טבלה לפי השם שליד (`cachedResultName`: Invoices, Customers…) |
| מזהי workflows | `WF_ERR_WORKFLOW_ID`, `WF8_WORKFLOW_ID`, `WF3_WORKFLOW_ID`, `WF5b_WORKFLOW_ID`, `WF10_WORKFLOW_ID` | בהגדרות של כל workflow (Error Workflow) בוחרים את WF-ERR. בצמתי "Execute Workflow" בוחרים את WF8 (ב-WF1), את WF3 (ב-WF13), את WF5b (ב-WF5 וב-WF13) ואת WF10 (ב-WF5b) |
| כתובת ה-n8n | `YOUR-N8N-INSTANCE.app.n8n.cloud` | מחליפים בכתובת שלכם (צומת "רישום ב-ErrorLog" ב-WF8 וב-WF3) |
| כתובת אשכול Qdrant | `YOUR-CLUSTER.cloud.qdrant.io:6333` | מדביקים את כתובת האשכול בצומת "הגדרות" של WF6 ו-WF7. בלי כתובת הם עוצרים עם הסבר, לפני שמשלמים על embeddings |
| פרטי התחברות | רק השם, בלי id | מחברים Airtable, Google Drive, PDF.co, Gmail, OpenAI, Qdrant ושני בוטים בטלגרם (שירות ומנהל) |
| כתובת הבדיקה של סוכן המכירות (`testRecipient` בצומת "הגדרות" של WF4a ו-WF4b) | ריק | ממלאים תיבה שלכם, **שונה מהשולח**. בלי כתובת WF4a נעצר לפני ה-AI ולא שולח (D-17) |
| ה-Chat ID של בעל העסק (`ownerChatId` בצומת "הגדרות" של WF9 ושל WF10) | ריק | כותבים לבוט המנהל. בלי Chat ID הוא עונה רק עם ה-Chat ID של מי שכתב. מדביקים אותו ב"הגדרות" של שניהם ומפרסמים. ב-WF5b הצומת "אישור מנהל (WF10)" מיובא כבוי: מפעילים אותו אחרי ש-WF10 מוכן |

כל ה-workflows מיובאים כבויים, ובלי נתוני בדיקה (`pinData` ריק).

## ייבוא

ב-n8n: Create workflow, ואז "…" > Import from File. כדאי לייבא לפי הסדר הזה, כדי שכל workflow שמפנים אליו כבר יהיה קיים:

1. WF-ERR
2. WF8, ואז WF1
3. WF10, ואז WF5b, ואז WF5
4. WF3, ואז WF13
5. WF4a, WF4b, WF6, WF7, WF9

אחר כך עוברים על הטבלה למעלה, ומפרסמים רק את מה שצריך לרוץ. WF6 ו-WF7 רצים ידנית, ורק כשמסמך או מוצר משתנים.

## ייצוא מחדש

1. מורידים מ-n8n (בתפריט "…" של ה-workflow: Download) לתיקייה **מחוץ לריפו**. הקובץ הגולמי מכיל מזהים של החשבון.
2. מריצים מתוך `ai-erp`:
   ```bash
   python scripts/export_workflows.py clean <התיקייה>          # כל מה שבתיקייה
   python scripts/export_workflows.py clean <התיקייה> WF3      # רק WF3
   ```
   שמים בתיקייה גם את ה-workflows שמפנים אליהם (WF-ERR, WF8, WF3, WF5b, WF10), כדי שהמזהה שלהם יוחלף בשם קריא.
3. הבדיקה רצה בסוף מעצמה. בדיקה בלבד: `python scripts/export_workflows.py check` (קוד 0 = תקין).
