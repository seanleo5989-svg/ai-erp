# סרטון: הזמנה אחת מקצה לקצה

**לצפייה בדפדפן, בעברית ובאנגלית עם כתוביות:** https://seanleo5989-svg.github.io/ai-erp/docs/video/

[![החנות מימין, n8n משמאל: ההזמנה נשמרת ב-Airtable דרך n8n](poster-he.jpg)](https://seanleo5989-svg.github.io/ai-erp/docs/video/)

כדקה ורבע, בשני חלונות: מצד אחד החנות, ומהצד השני מה ש-n8n עושה עם ההזמנה.

| | עברית | English |
|---|---|---|
| סרטון | [live-order-he.mp4](live-order-he.mp4) | [live-order-en.mp4](live-order-en.mp4) |
| כתוביות | [live-order-he.vtt](live-order-he.vtt) | [live-order-en.vtt](live-order-en.vtt) |

**סרטון קצר נוסף (22 שניות):** [chat-he.mp4](chat-he.mp4). שאלה בצ'אט של החנות ("תוך כמה זמן מגיע משלוח?"), והתשובה מהשרת: WF13 · ה-API של האפליקציה מעביר אותה ל-WF5b · המוח של בוט השירות, שעונה מתוך מדיניות המשלוחים. צולם ב-08.12.2026 מהאתר המקומי, מול n8n האמיתי.

## מה רואים

1. **הזמנה:** החנות שולחת את ההזמנה ל-**WF13 · ה-API של האפליקציה**. המחיר מחושב מחדש בשרת, והלקוחה וההזמנה נשמרות ב-Airtable.
2. **תשלום:** דף התשלום של ספק הסליקה. כאן הוא מדומה, בלי כרטיס ובלי חיוב. בחנות אמיתית הלקוח עובר לדף מאובטח של הספק, והחנות מקבלת רק אישור חתום.
3. **אישור התשלום:** WF13 בודק את הסכום, מונע כפילות, מסמן את ההזמנה Paid ופותח טיוטה של חשבונית מס-קבלה.
4. **מסמך מס:** כדקה אחר כך **WF1 · אימות מסמכי מס** מאשר את הטיוטה, ו-**WF8 · הפקת מסמך מס** שומר PDF ממוספר ב-Google Drive.

## מה אמיתי, ומה בדוי

- **אמיתי:** ההרצות ב-n8n Cloud, הרשומות ב-Airtable, קובץ ה-PDF (PDF.co) והשמירה ב-Google Drive.
- **בדוי:** החנות, המוצרים, הלקוחה והפרטים שלה, והתשלום.

בגרסה האנגלית שמות הצמתים ב-n8n תורגמו. החנות עצמה בעברית.

## In English

A 70-second split-screen demo: the store on one side, and what n8n does with the order on the other. One fictional order goes through the app API (WF13), a simulated payment page, the tax document check (WF1) and the issuing workflow (WF8), which saves a numbered PDF to Google Drive. The n8n runs, Airtable records and the Drive file are real. The store, the customer and the payment are fictional.

---

הקריינות הופקה בבינה מלאכותית. עברית: קול BlueTTS ‏(blue-noa), נתוני LibriTTS-R ‏(CC BY 4.0). אנגלית: Kokoro ‏(af_sky, Apache-2.0).
Narration generated with AI.
