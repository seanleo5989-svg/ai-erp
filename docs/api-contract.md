# חוזה WF13 (API לאפליקציה): האפליקציה ← n8n (K5)

**טיוטה, 04.12.2026 (עודכן באותו יום: תשלומים בלי ריבית, ובלי שרת בפרויקט). עדכון 06.12.2026: WF13 נבנה ב-n8n (`fGhL0nVQ3FvAbvYa`, לא מפורסם) ונבדק בנתונים מוצמדים בלבד. מה שנבנה בפועל: סעיפים 5–6. סעיפים 1–2 הם התכנון המקורי לדרך עם שרת.** מה שכתוב כאן סוכם בין שני סשנים של Claude: סשן הפרויקט (WF13, n8n, Airtable) וסשן החזית (`app/`). שינויי סכמה ב-Airtable מסומנים ⏳ ומחכים לאישור של שון. בניית WF13 מתוכננת לשלב 5.

## 1. מעטפת ואימות

- **כתובת:** Webhook אחד, `POST`, ב-WF13.
- **גוף:** `{ "action": "<שם>", "table": "<טבלה>", "payload": { ... } }`. צ'אט: `{ "action": "chat", "message": "..." }`, והתשובה `{ "reply": "..." }`.
- **אימות:** כותרת עם סוד משותף. הסוד שמור רק בפונקציית השרת (Vercel) וב-n8n, אף פעם לא בדפדפן ולא בריפו (R48).
- **רשימה מותרת:** WF13 מקבל רק `action` ו-`table` שמופיעים ברשימה. כל השאר נדחה.
- **קודים:** ‏401 אם הכותרת חסרה או שגויה. ‏400 אם הגוף לא עומד בסכמה. ‏200 לכל תוצאה עסקית, עם `ok` ו-`status`.

## 2. תשלום: מהספק עד המסמך

```text
ספק סימולציה ──(הודעה חתומה HMAC)──► פונקציית שרת ב-Vercel
   בודקת חתימה, סכמה וטריות (עד 5 דקות)
        └──(payment.confirmed, כותרת סוד)──► WF13
              בודק הזמנה, סכום ומניעת כפילות מול Airtable
              מסמן Paid ← יוצר טיוטה ב-Invoices ← WF1 מאמת ← WF8 מפיק PDF
```

> ⏳ **לפי סשן החזית (04.12):** בפרויקט אין ספק סליקה אמיתי ואין שרת Vercel. הדרך הזאת מתועדת להמשך, עד ההחלטה בסעיף 4 (החלטה 6).

הדפדפן לא קורא ל-WF13 בנושא תשלום. מקור האמת לסכום ולמניעת כפילות הוא WF13 מול Airtable, ולא פונקציית השרת: היא בלי זיכרון, ולכן לא יכולה לדעת בוודאות שהודעה כבר טופלה.

### 2.1 הודעת הספק ← פונקציית השרת (`payment.result`)

החתימה: HMAC-SHA256 בקידוד hex, על הגוף הגולמי בדיוק כפי שנשלח. שם הכותרת ב-Vercel ייקבע בבנייה. במצב המקומי החתימה מגיעה בשדה נפרד: `{ rawBody, signature }`.

| שדה | ערך |
|---|---|
| `type` | `"payment.result"` |
| `providerRef` | מזהה התשלום אצל הספק |
| `txId` | מזהה העסקה |
| `orderId` | מזהה ההזמנה |
| `amount` | סכום ההזמנה הכולל בשקלים (`total` = מוצרים + משלוח). ההשוואה נעשית באגורות |
| `currency` | `"ILS"` |
| `status` | `success` \| `declined` \| `cancelled` |
| `method` | `card` \| `bit` \| `wallet` |
| `installments` | ‏1, חוץ מכרטיס. בכרטיס: 1–36, נקבע בקופה ונלקח רק מההזמנה השמורה |
| `occurredAt` | זמן ISO |

**תשלומים בכרטיס (החלטת שון, לפי סשן החזית, 04.12):**
- תמיד בלי ריבית. הסכום לא משתנה לפי מספר התשלומים.
- עד 12 תשלומים. עד 36 כשסכום ההזמנה, כולל משלוח, מעל ‏2,000 ₪.
- ההגדרה בקוד: `app/shared/js/store-data.js`, ‏`installments: { max: 12, maxAbove: 36, above: 2000 }`.
- היסטוריה: באותו יום נקבעה ריבית של 3.5% מ-6 תשלומים, ושון ביטל אותה.

**תשובת האימות (`verifyNotification`):**
- **קודי HTTP:** ‏401 `bad_signature`. ‏400 `bad_schema`. ‏200 לכל תוצאה עסקית.
- **`status`:** אחד מ-`paid`, `duplicate`, `declined`, `cancelled`, `rejected`.
- **`reason`, כשהתשובה `rejected`:**
  - `stale`: עברו יותר מ-5 דקות מ-`occurredAt`.
  - `order_not_found`: ההזמנה לא נמצאה.
  - `unknown_payment`: התשלום לא מוכר.
  - `amount_mismatch`: הסכום שונה מסכום ההזמנה.
  - `double_payment`: ההזמנה כבר שולמה בעסקה אחרת.
  - `order_not_payable`: ההזמנה לא במצב שאפשר לשלם בו.
- **משימה בעדיפות גבוהה:** נפתחת כשהסיבה היא `amount_mismatch`, `double_payment` או `order_not_payable`.

### 2.2 פונקציית השרת ← WF13 (`payment.confirmed`)

נשלח רק כשהספק החזיר `success`.

```json
{ "action": "payment.confirmed", "table": "Orders",
  "payload": {
    "orderId": "ORD-0012",
    "paymentId": "PAY-0001",
    "provider": "sim",
    "providerRef": "SIM-…",
    "txId": "TX-…",
    "amount": 468, "currency": "ILS",
    "method": "card",
    "installments": 1,
    "confirmedAt": "2026-12-04T09:01:00.000Z",
    "confirmedBy": "provider",
    "idempotencyKey": "pay:ORD-0012:1"
  } }
```

**מה WF13 עושה, לפי הסדר:**
1. **מזהה ההזמנה:** `orderId` הוא המפתח `ORD-####` מ-`Orders.OrderId`. אם החזית מציגה מספר משלה (למשל `SE-10247`), פונקציית השרת ממפה אותו למפתח לפני השליחה.
2. **סכום:** הבדיקה היא `Math.round(amount*100) === Math.round(Orders.Total*100)`, והמטבע חייב להיות `ILS`. אין תשלום חלקי בגרסה 1. כל סכום אחר נדחה עם `amount_mismatch`, נרשם ב-`ErrorLog` ופותח משימה.
3. **מצב ההזמנה:**

   | מצב ב-Airtable | תוצאה |
   |---|---|
   | `New` | ממשיכים |
   | `Paid` עם אותו `txId` | `{ ok:true, status:"duplicate" }`. אין כתיבה שנייה ואין מסמך שני |
   | `Paid` עם `txId` אחר | `rejected` / `double_payment`. נרשם ב-`ErrorLog`, ונפתחת משימה לשון. אין החזרים כספיים בגרסה 1 |
   | `Cancelled`, `Shipped`, `Delivered` | `rejected` / `order_not_payable` |

4. **מניעת כפילות:** ⏳ שדה חדש, `Orders.PaymentRef` (ערך: `idempotencyKey`), ושדה `Orders.PaidAt`.
   - **בלי אישור לשדות:** פתרון ביניים מתועד. שורה ראשונה `PAY:<txId>` בשדה `Orders.Notes`.
   - **מרוץ בין שתי הודעות:** WF13 כותב את המזהה, קורא אותו שוב, וממשיך רק אם חזר המזהה שלו. זו אותה שיטת נעילה כמו ב-WF8.
5. **Paid ומסמך:**
   - WF13 מסמן את ההזמנה כ-`Paid`, ויוצר טיוטה ב-`Invoices`: סוג חשבונית מס/קבלה, שאחד משלושת הסוגים ש-WF1 כבר מכיר, ה-`OrderId`, וסכום לפי `Orders.Total`.
   - WF13 לא קורא ל-WF1 או ל-WF8 ישירות. הטריגר הקיים של WF1 אוסף את הטיוטה בתוך דקה בערך, ו-WF8 מפיק את ה-PDF.
   - WF1 כבר דוחה מסמך שני לאותה הזמנה, וזה קו הגנה שני.
   - יתווסף גם ל-WF1 בדיקה שההזמנה לא בוטלה (פתוח היום).

**תשובה:** `{ ok, status: "paid" | "duplicate" | "rejected", reason?, orderId, invoiceDraftId? }`.

**העברה בנקאית:** `provider: "bank"` עם `confirmedBy: "staff:<role>"` (manager או sales). האסמכתה חייבת להתאים ל-`^[\p{L}\p{N}-]{3,30}$`. ההודעה עוברת דרך אותה פונקציית שרת, עם בדיקת הרשאת מנהל, ולעולם לא ישירות מהדפדפן. בגרסה 1 של WF13 בונים קודם את `sim`, ואת `bank` רק אם יישאר זמן.

### 2.3 רשומת התשלום בצד המקומי (`app/`)

אחת לכל ניסיון תשלום. ⏳ טבלת `Payments` ב-Airtable רק באישור של שון.

| שדה | ערך |
|---|---|
| `id` | `PAY-0001` |
| `orderId` | מזהה ההזמנה |
| `provider` | `sim` \| `bank` |
| `providerRef` | מזהה אצל הספק, או אסמכתת העברה |
| `txId` | בהעברה: `BANK-<orderId>-<n>` |
| `amount` | סכום |
| `currency` | מטבע |
| `status` | `pending` \| `paid` \| `failed` \| `cancelled` \| `expired` \| `needs_refund` \| `refunded` |
| `method` | אמצעי תשלום |
| `installments` | מספר תשלומים |
| `idempotencyKey` | `pay:<orderId>:<n>` או `bank:<orderId>:<n>` |
| `createdAt` | זמן יצירה |
| `confirmedAt` | זמן אישור |
| `confirmedBy` | `provider` \| `status-check` \| `staff:<role>` |

**בהזמנה המקומית:** `order.payment = { method, status (pending|paid|refunded|cancelled), paidAt, installments, txId, ref, lastResult: { status, at } }`.

**כללים נוספים:**
- דף התשלום נפתח עם קוד חתום וחד-פעמי, בתוקף 30 דקות (D-17).
- תשלום שלא הגיעה עליו הודעה נסגר בבדיקה יזומה מול הספק (`getStatus`, `confirmedBy: "status-check"`).
- **אין שדות כרטיס בשום מקום**: לא בטפסים, לא בהודעות, לא בלוגים ולא ב-Airtable.

קבצי החזית: `app/shared/js/pay-core.js`, `pay-provider-sim.js`, `pay-adapter.js`, `store-db.js`, `tests/payments.test.js`.

## 3. מצבי הזמנה: חזית מול Airtable

| בחזית | ב-Airtable (`Orders.Status`) |
|---|---|
| received ("התקבלה, ממתינה לתשלום") | `New` |
| paid | `Paid` |
| packing | `Paid` (שלב מחסן, רק בחזית) |
| shipped | `Shipped` |
| delivered | `Delivered` |
| return_requested | `Delivered`, ושורה ב-`Tasks` |
| refunded | אין. ⏳ ערך חדש רק באישור |
| cancelled | `Cancelled` |

"הופקה חשבונית" אינו מצב נפרד: יש מסמך מקושר להזמנה (`Orders.InvoiceId`).

## 4. החלטות פתוחות לשון (לפני חיבור החזית)

| # | החלטה | למה זה חשוב |
|---|---|---|
| 1 | **קטלוג אחד:** 27 הדגמים של החזית או 30 המוצרים ב-Airtable | Airtable הוא מקור האמת (R10). WF4a ו-WF7 קוראים מ-`Products`. שני קטלוגים = הבוטים והמיילים מציעים מוצרים שלא נמכרים באתר |
| 2 | **עגלה עם כמה מוצרים:** טבלת `OrderLines` או מוצר אחד בכל קנייה | היום כל שורה ב-`Orders` היא מוצר אחד. עם `OrderLines`: `Orders.Total` נשאר סכום השורות, ולכן WF1, WF8 ובדיקת התשלום לא משתנים |
| 3 | **`Orders.PaymentRef` ו-`Orders.PaidAt`** | מניעת קליטה כפולה של תשלום. בלעדיהם: פתרון ביניים ב-`Notes` |
| 4 | **טבלת `Payments`** | תיעוד כל ניסיון תשלום ב-Airtable. לא נדרש לגרסה 1 |
| 5 | ~~ריבית תשלומים ב-Airtable~~ | **בוטל 04.12:** שון ביטל את הריבית. ‏`Orders.Total` = מוצרים + משלוח, ואין שדה חדש |
| 6 | **איך האתר מדבר עם n8n בלי שרת** | לפי סשן החזית, שון החליט שאין ספק סליקה אמיתי ואין שרת Vercel בפרויקט, ושניהם רק מתועדים להמשך. בלי פונקציית שרת אין מקום שומר סוד מחוץ לדפדפן, ולכן הדרך בסעיף 2 לא תעבוד בפרויקט כמו שהיא. צריך לבחור: (א) התשלום נשאר הדמיה בתוך האתר, וסעיף 2 נשאר תיעוד לעתיד; (ב) האתר שולח ל-WF13 רק פעולות בלי סוד, עם הגבלות ב-n8n, וזה פחות בטוח ומתועד ככזה; (ג) שרת קטן רק לחיבור הזה. ההחלטה משפיעה על שלב 5. **בתשלום: (א)**. שון הבהיר בסשן החזית שפרויקט הגמר הוא הדמיה בלבד, וספק אמיתי ו-Vercel יבואו בפרויקט האמיתי. לפי דבריו שם ב-04.12 (מצוטט שם, לא נאמר בסשן הזה): ספק אמיתי ושרת ב-Vercel "נעשה בהמשך", ובינתיים "משהו דומה רק בשביל הפרויקט", מתועד במדריך. **פתוח:** שאר החיבור של האתר ל-n8n (ליד, צ'אט, קריאה), שלא נדון |

## 5. WF13 כפי שנבנה (06.12.2026)

**שני Webhooks, `POST`, גוף `{ "action": "...", "payload": { ... } }`. התשובה תמיד JSON.** הכתובת האמיתית לא בקוד: `app/shared/js/api-config.js` מחזיק ממלא מקום, והכתובת מוזנת במערכת הצוות (מסך "חיבור ל-n8n") ונשמרת בדפדפן.

| | `ai-erp-public` (חנות, בלי סוד) | `ai-erp-staff` (צוות) |
|---|---|---|
| אימות | אין סוד (אין שרת שישמור אותו, החלטה 6ב). הגנות: רשימת Origin, מגבלת קצב לכל IP (20 בדקה, צ'אט 6), גוף עד 8,000 תווים, בדיקת מבנה קפדנית | Header Auth, כותרת `x-aierp-key`. בחזית הקוד נשמר רק ב-sessionStorage |
| Origin מותר | `http://127.0.0.1:8795`, `http://localhost:8795`, `https://seanleo5989-svg.github.io` | אותם |
| פעולות | `lead.create`, `order.create`, `payment.confirmed` (הדמיה), `order.track`, `chat` | `dashboard`, `list`, `invoice.draft`, `order.status`, `task.update` |

**קודים:** ‏400 מבנה שגוי או פעולה לא מוכרת (`invalid` / `too_large` / `unknown_action`), ‏403 מקור לא מורשה, ‏429 יותר מדי בקשות, ‏503 צ'אט לא זמין. דחייה עסקית: ‏200 עם `{ ok:false, status:'rejected', reason, message }`. אין פרטים פנימיים בתשובה.

### 5.1 פעולות ציבוריות

| פעולה | payload | תשובה |
|---|---|---|
| `lead.create` | `name, email, phone?, company?, interest` | `status: new \| duplicate` (דרך WF3) |
| `order.create` | `storeOrderId (SE-…), customer{name,email,phone,company?,city}, lines[{sku,qty}], shipping{method}` | `status: created \| existing, orderId (ORD-…), total, subtotal, shipping`. המחיר מחושב מחדש מ-`Products`. אותו SE פעמיים מחזיר את הקיימת |
| `payment.confirmed` | `orderId (ORD-…), email, txId, amount, method (card\|bit\|wallet), installments, providerRef, provider:'sim'` | `status: paid \| duplicate \| rejected`. סימון `PAY:<txId>` ב-Notes וקריאה חוזרת, Paid וטיוטה ב-Invoices. `amount_mismatch` / `double_payment` / `order_not_payable` ← ErrorLog ומשימה (`Type=Ops`, `Channel=Store`) |
| `order.track` | `email` + `orderId` או `storeOrderId` | `status: found` עם `order{orderId, storeOrderId, status, statusText, orderDate, total}`, או `not_found` כשהמייל והמספר לא שייכים זה לזה |
| `chat` | `sessionId` (8–64 תווים, בלי קידומת), `message` (1–500) | `{ ok, reply, source[], handoff }`, או ‏503 `unavailable`. המוח: WF5b (`GD2EZOpPluPxnZ9a`), קלט `{channel:'web', sessionId, text}`. בהעברה לנציג WF5b פותח בעצמו משימה (`Type=Service`, `Channel=Store`), ו-WF13 לא פותח שנייה |

### 5.2 פעולות צוות

| פעולה | payload | תשובה |
|---|---|---|
| `dashboard` | — | `revenueMonth, invoices{unpaid,inProgress,rejected}, leadsByStatus, ordersByStatus, tasksToday{count,items[{id,title,type,due,priority,status}]}, serviceOpen` |
| `list` | `table` (Orders/Invoices/Leads/Tasks/Customers/Products/ErrorLog), `limit` 1–100, `type?` (רק Tasks: Sales/Service/Ops) | `rows` עם שדות מותרים בלבד. ב-Tasks סוג ריק = Sales |
| `invoice.draft` | `docType, customerId, orderId?, description, total, paymentStatus?` | `status: draft`, או `rejected/order_closed` להזמנה Cancelled/Refunded (כמו כלל 10 של WF1) |
| `order.status` | `orderId, status` (Paid/Shipped/Delivered/Cancelled/Refunded) | `status: updated, from, to, invoice: draft\|none`, או `bad_transition`. New←Paid ידני יוצר טיוטת מסמך |
| `task.update` | `recordId (rec…), status` (Open/InProgress/Done) | `status: updated` |

**הרשאות תפקיד** (מנהל / מכירות / תפעול) נאכפות רק בממשק. בשרת יש קוד צוות אחד.

## 6. החזית מול WF13

- **`app/shared/js/api.js`:** `fetch` עם מגבלת 8 שניות, שגיאות בעברית, מצב "מחובר" רק אחרי תשובה אמיתית מהשרת. CSP בחנות ובמערכת הצוות: `connect-src 'self' https://*.app.n8n.cloud`.
- **חנות:** טופס יצירת קשר ← `lead.create` (אחרי השמירה המקומית). קופה ← `order.create` (מחכים לתשובה לפני דף הספק). אחרי תשלום מוצלח בהדמיה ← `payment.confirmed`. יומן מקומי `aierp.n8n.orders` מחבר SE ל-ORD, ומנסה שוב בטעינה הבאה בתקלת רשת (עד 8 פעמים). דחייה עסקית לא נשלחת שוב. עמוד התודה מציג את המצב האמיתי.
- **צ'אט "צריכים עזרה?":** כפתור צף וחלון שיח (`role=dialog`, יומן `aria-live`, Esc סוגר). בלי חיבור או בתקלה: "העוזר האוטומטי לא זמין כרגע", כפתור "נציג אנושי" וקישור לטופס. לצ'אט מגבלת זמן משלו (`chatTimeoutMs`, 25 שניות ב-`api-config.js`), כי תשובת AI לוקחת יותר מהבקשות האחרות.
- **נציג אנושי (06.12):** כפתור קבוע "🙋 נציג אנושי" בראש החלון, וכפתורי "כן / לא" כשהבוט מציע נציג. בחיבור ל-n8n נשלח "נציג", והמוח של הבוט פותח משימה לצוות (Type=Service). בכל מצב נפתחת שיחה בתיבת "צ'אט חי מהאתר" במערכת הצוות (`פניות שירות`), עם כל מה שהלקוח שאל את הבוט. הנציג עונה משם, והתשובה מופיעה אצל הלקוח. **השיחה החיה נשמרת בדפדפן** (`StoreDb.openChat / chatSay / closeChat`), כמו כל מצב ההדגמה: הלקוח והנציג צריכים להיות באותו דפדפן. במערכת אמיתית ההודעות יעברו דרך השרת.
- **מערכת הצוות, "חיבור ל-n8n":** כתובת, קוד צוות, בדיקת חיבור, לוח בקרה חי, רשימות, עדכון מצב הזמנה, טיוטת מסמך וסימון משימה. בתפריט: "מחובר ל-n8n" או "לא מחובר · מצב הדגמה". שאר המסכים נשארים על נתוני ההדגמה.
- **בדיקות:** `tests/api-client.test.js`, `tests/wf13-*.test.js`.
