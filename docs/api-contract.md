# חוזה ה-API: האפליקציה ← n8n (WF13)

החנות ומערכת הצוות מדברות עם השרת רק דרך WF13. אין לאפליקציה שרת משלה ואין בה מפתחות (D-06, D-21).

## 1. המעטפת

- **שני webhooks, `POST`.** `ai-erp-public` לחנות, ו-`ai-erp-staff` לצוות.
- **גוף:** `{ "action": "<שם>", "payload": { ... } }`. התשובה תמיד JSON.
- **הכתובת.** `app/shared/js/api-config.js` מחזיק את כתובת השרת, ולכן כל מבקר מחובר. היא ציבורית בכוונה ואינה סוד: ההגנות בשרת (הטבלה למטה). במסך "חיבור לשרת" במערכת הצוות אפשר להחליף אותה בדפדפן מסוים.

| | `ai-erp-public` (חנות) | `ai-erp-staff` (צוות) |
|---|---|---|
| אימות | בלי סוד: אתר סטטי לא יכול לשמור סוד. ההגנות: רשימת מקורות מורשים, מגבלת קצב לכל כתובת (20 בדקה, צ'אט 6), עד 300 הודעות צ'אט ביום לכל האתר יחד (מתאפס בחצות, שעון ישראל), גוף עד 8,000 תווים, בדיקת מבנה קפדנית | Header Auth, כותרת `x-aierp-key`. הקוד נשמר בדפדפן רק ב-sessionStorage |
| מקורות מורשים | `http://127.0.0.1:8795`, `http://localhost:8795`, `https://seanleo5989-svg.github.io` | אותם |
| פעולות | `lead.create`, `order.create`, `payment.confirmed`, `order.track`, `chat` | `dashboard`, `list`, `invoice.draft`, `order.status`, `task.update` |

**קודים:**

| קוד | מתי |
|---|---|
| 200 | כל תוצאה עסקית, עם `ok` ו-`status`. דחייה עסקית: `{ ok: false, status: "rejected", reason, message }` |
| 400 | מבנה שגוי או פעולה לא מוכרת (`invalid`, `too_large`, `unknown_action`, `wrong_table`) |
| 403 | מקור לא מורשה, או קוד צוות חסר או שגוי |
| 429 | יותר מדי בקשות, או שהצ'אט הגיע למכסה היומית (ההודעה מפנה ל"נציג אנושי") |
| 503 | הצ'אט לא זמין, או שהשמירה ל-Airtable נכשלה גם בניסיון השני (`status: "unavailable"`, `error: "write_failed"`). הכשל נרשם ב-ErrorLog. ניסיון חוזר בטוח: אותה הזמנה או אותו תשלום לא נרשמים פעמיים |

בתשובות אין פרטים פנימיים ואין הודעות שגיאה טכניות.

**`{ action, table, payload }`, והשרת בודק את `table`.** כמו בדרישות הפרויקט, כל כתיבה מהאפליקציה נשלחת כ-`{ action, table, payload }`: `lead.create` ← `Leads`, `order.create` ו-`payment.confirmed` ← `Orders`, `invoice.draft` ← `Invoices`, `order.status` ← `Orders`, `task.update` ← `Tasks` (הטבלה בסעיף 7). השרת לא כותב לטבלה שהדפדפן ביקש: הוא קובע את הטבלה לפי הפעולה, ובודק ש-`table` שנשלח מתאים לה. `table` שלא מתאים מחזיר 400 עם `status: "wrong_table"` והודעה בעברית, כך שמבקר באתר לא יכול לבקש לכתוב לטבלה אחרת, למשל `Invoices` במקום `Leads`. קריאות (`order.track`, `dashboard`) והצ'אט נשלחים בלי `table`. בקשה בלי `table` עדיין מתקבלת, כדי שגרסה ישנה של האפליקציה לא תישבר. בפעולת הצוות `list` הטבלה נמצאת ב-`payload.table`, מתוך רשימה סגורה של 7 טבלאות, לקריאה בלבד; אם נשלח גם `table` ברמת הבקשה, הוא חייב להיות זהה.

**הצ'אט באותה מעטפה.** בדרישות: `{ action: "chat", message }` והתשובה בשדה `reply`. כאן ההודעה נמצאת בתוך `payload`, יחד עם מזהה השיחה, כדי שלכל גולש יהיה זיכרון שיחה משלו:

```json
{ "action": "chat", "payload": { "sessionId": "w3f9c2a71b04e5d6c7a8b9c0", "message": "כמה עולה משלוח עד הבית?" } }
```

התשובה (דוגמה למבנה. הטקסט ב-`reply` מקוצר):

```json
{ "ok": true, "reply": "משלוח עד הבית עולה 39 ₪, וחינם בהזמנה מ-499 ₪…", "source": ["…"], "handoff": false }
```

האתר מציג רק את `reply`. את המקור (`source`) הוא לא מציג ללקוח. בטלגרם שורת המקור כן מופיעה.

## 2. פעולות החנות

| פעולה | payload | תשובה |
|---|---|---|
| `lead.create` | `name, email, phone?, company?, interest` | `status: new \| duplicate` (דרך WF3) |
| `order.create` | `storeOrderId (SE-…), customer{name,email,phone,company?,city}, lines[{sku,qty}], shipping{method}` | `status: created \| existing, orderId (ORD-…), total, subtotal, shipping`. המחיר מחושב מחדש מ-`Products`. אותו `SE-…` פעמיים מחזיר את ההזמנה הקיימת |
| `payment.confirmed` | `orderId (ORD-…), email, txId, amount, method (card\|bit\|wallet), installments, providerRef, provider:'sim'` | `status: paid \| duplicate \| rejected`. תשלום תקין: ההזמנה עוברת ל-`Paid` ונוצרת טיוטת מסמך מס ב-`Invoices`. `amount_mismatch`, `double_payment`, `order_not_payable` ← רישום ב-`ErrorLog` ומשימה לצוות (`Type=Ops`, `Channel=Store`) |
| `order.track` | `email` + `orderId` או `storeOrderId` | `status: found` עם `order{orderId, storeOrderId, status, statusText, orderDate, total}`, או `not_found` כשהמייל והמספר לא שייכים זה לזה |
| `chat` | `sessionId` (8–64 תווים), `message` (1–500 תווים) | `{ ok, reply, source[], handoff }`, או 503. התשובה מגיעה מהמוח של בוט השירות (WF5b), עם `channel: "web"`. בהעברה לנציג WF5b פותח משימה (`Type=Service`, `Channel=Store`) |

## 3. פעולות הצוות

| פעולה | payload | תשובה |
|---|---|---|
| `dashboard` | — | `revenueMonth, invoices{unpaid,inProgress,rejected}, leadsByStatus, ordersByStatus, tasksToday{count,items[{id,title,type,due,priority,status}]}, serviceOpen` |
| `list` | `table` (Orders, Invoices, Leads, Tasks, Customers, Products, ErrorLog), `limit` 1–100, `type?` (ב-Tasks: Sales, Service, Ops) | `rows` עם שדות מותרים בלבד |
| `invoice.draft` | `docType, customerId, orderId?, description, total, paymentStatus?` | `status: draft`, או `rejected` עם `order_closed` להזמנה שבוטלה או שהכסף עליה הוחזר (כמו כלל 10 ב-WF1) |
| `order.status` | `orderId, status` (Paid, Shipped, Delivered, Cancelled, Refunded) | `status: updated, from, to, invoice: draft \| none`, או `bad_transition`. מעבר ידני מ-`New` ל-`Paid` יוצר טיוטת מסמך מס |
| `task.update` | `recordId, status` (Open, InProgress, Done) | `status: updated` |

הרשאות התפקידים (מנהל, מכירות ושירות, מחסן) נאכפות בממשק. בשרת יש קוד צוות אחד (D-21).

## 4. תשלום: מהדף של ספק הסליקה עד המסמך

```text
קופה ──► order.create (WF13 מחשב מחיר) ──► דף ספק הסליקה (הדמיה)
                                              │ הצלחה
                                              ▼
                          payment.confirmed (WF13)
                            בדיקת הזמנה, סכום וכפילות מול Airtable
                            Paid ← טיוטה ב-Invoices ← WF1 מאמת ← WF8 מפיק PDF
```

- **אין שדות כרטיס בשום מקום:** לא בטפסים, לא בהודעות, לא בלוגים ולא ב-Airtable. פרטי התשלום נשארים אצל ספק הסליקה.
- **כפילות:** כל תשלום מסומן ב-`PAY:<txId>`. אותו `txId` פעמיים מחזיר `duplicate`, ותשלום שני על הזמנה ששולמה נדחה (`double_payment`).
- **בעסק אמיתי** האישור מגיע מחברת הסליקה ישירות לשרת, בהודעה חתומה, ולא מהדפדפן. החוזה של `payment.confirmed` נשאר זהה, ורק המקור שלו משתנה.

**בצד האפליקציה:** `app/shared/js/pay-core.js` (הכללים), `pay-provider-sim.js` (ספק ההדמיה), `pay-adapter.js` (החיבור לקופה) ו-`tests/payments.test.js`.

## 5. מצבי הזמנה: אפליקציה מול Airtable

| באפליקציה | ב-Airtable (`Orders.Status`) |
|---|---|
| התקבלה, ממתינה לתשלום (`received`) | `New` |
| שולמה (`paid`) | `Paid` |
| באריזה (`packing`) | `Paid` (שלב מחסן באפליקציה) |
| נשלחה (`shipped`) | `Shipped` |
| נמסרה (`delivered`) | `Delivered` |
| בקשת החזרה (`return_requested`) | `Delivered`, ומשימה ב-`Tasks` |
| זוכתה (`refunded`) | `Refunded` |
| בוטלה (`cancelled`) | `Cancelled` |

"הופקה חשבונית" אינו מצב נפרד: יש מסמך מקושר להזמנה.

## 6. האפליקציה מול WF13

- **`app/shared/js/api.js`:** `fetch` עם מגבלת זמן (8 שניות, צ'אט 25), שגיאות בעברית, ומצב "מחובר" רק אחרי תשובה אמיתית מהשרת. CSP בחנות ובמערכת הצוות: `connect-src 'self' https://*.app.n8n.cloud`.
- **החנות:** טופס יצירת קשר ← `lead.create`. קופה ← `order.create`, ורק אחרי התשובה עוברים לדף הספק. תשלום מוצלח ← `payment.confirmed`. יומן מקומי מחבר בין מספר ההזמנה בחנות (`SE-…`) למספר בשרת (`ORD-…`), ושולח שוב בטעינה הבאה כשהייתה תקלת רשת (עד 8 פעמים). דחייה עסקית לא נשלחת שוב. עמוד התודה מציג את המצב האמיתי.
- **צ'אט "צריכים עזרה?":** כפתור צף וחלון שיח (`role=dialog`, יומן `aria-live`, Esc סוגר). כשהשרת לא זמין: הודעה ברורה, כפתור "נציג אנושי" וקישור לטופס.
- **נציג אנושי:** כפתור קבוע בראש החלון, וכפתורי "כן / לא" כשהבוט מציע נציג. השיחה נפתחת בתיבת "צ'אט חי מהאתר" במסך "פניות שירות" במערכת הצוות, עם מה שהלקוח כבר שאל. הנציג עונה משם, והתשובה מופיעה אצל הלקוח. במצב הדגמה השיחה החיה נשמרת בדפדפן, ולכן הלקוח והנציג צריכים להיות באותו דפדפן.
- **מערכת הצוות, "חיבור לשרת":** כתובת, קוד צוות, בדיקת חיבור, לוח בקרה חי, רשימות, עדכון מצב הזמנה, טיוטת מסמך וסימון משימה. בתפריט מוצג אם המערכת מחוברת או במצב הדגמה.
- **בדיקות:** `tests/api-client.test.js`, `tests/wf13-*.test.js`.

## 7. פעולה ← טבלה ב-Airtable ← workflow

הטבלה נקבעת בשרת לפי הפעולה. הדפדפן שולח את שם הטבלה בכל כתיבה (`table`), והשרת רק בודק שהוא מתאים לעמודה "כותב" כאן (R47).

| `action` | webhook | קורא | כותב | workflows |
|---|---|---|---|---|
| `lead.create` | חנות | `Leads`, `Customers` (כפילות ולקוח קיים) | `Leads`: `New` או `Duplicate`. ליד שגוי לא נשמר, ונרשם ב-`ErrorLog` | WF13 ← WF3 |
| `order.create` | חנות | `Products` (המחיר), `Customers`, `Orders` (אותו `SE-…`) | `Customers` (רק למייל שלא מוכר), `Orders` במצב `New` | WF13 |
| `payment.confirmed` | חנות | `Orders`, `Customers`, `Invoices` | `Orders` ← `Paid`, וטיוטה ב-`Invoices`. תשלום שנדחה: `ErrorLog` ו-`Tasks` | WF13 ← WF1 ← WF8 |
| `order.track` | חנות | `Orders`, `Customers` | — | WF13 |
| `chat` | חנות | המדיניות והקטלוג ב-Qdrant. בבירור הזמנה: `Customers`, `Orders` | `Tasks`, רק בהעברה לנציג | WF13 ← WF5b |
| `dashboard` | צוות | `Invoices`, `Leads`, `Tasks`, `Orders` | — | WF13 |
| `list` | צוות | טבלה אחת מתוך 7, רק שדות מותרים | — | WF13 |
| `invoice.draft` | צוות | `Orders` (שההזמנה לא בוטלה ולא זוכתה) | טיוטה ב-`Invoices` | WF13 ← WF1 ← WF8 |
| `order.status` | צוות | `Orders`, `Customers`, `Invoices` | `Orders`. במעבר מ-`New` ל-`Paid` גם טיוטה ב-`Invoices` | WF13 (← WF1 ← WF8) |
| `task.update` | צוות | — | `Tasks` | WF13 |

WF1 לא נקרא ישירות מ-WF13: הוא בודק כל דקה אם נוספה טיוטה ב-`Invoices`, ומעביר טיוטה תקינה ל-WF8. כתיבה שנכשלה גם בניסיון השני מחזירה 503 ונרשמת ב-`ErrorLog` (סעיף 1).

## 8. הטפסים באפליקציה: מה כל אחד מפעיל

| טופס | איפה | פעולה | מה קורה ב-n8n |
|---|---|---|---|
| הזמנה (הקופה) | החנות | `order.create`, ואחרי התשלום `payment.confirmed` | הזמנה ב-`Orders`, כרטיס לקוח ב-`Customers` כשהמייל חדש, ואחרי התשלום טיוטת מסמך מס ← WF1 ← WF8 |
| יצירת קשר | החנות | `lead.create` | WF3: נרמול, בדיקת כפילות ושמירה ב-`Leads` |
| הוספת ליד ידנית | מערכת הצוות, "לידים" | `lead.create` | כמו טופס יצירת הקשר. כשאין חיבור לשרת, הליד נשמר בדפדפן בלבד, וכך כתוב בטופס |
| טיוטת מסמך ידנית | מערכת הצוות, "חיבור לשרת" | `invoice.draft` (webhook הצוות, עם קוד צוות) | טיוטה ב-`Invoices` ← WF1 ← WF8. באתר הציבורי כניסת הצוות סגורה, ולכן הטופס הזה לא שולח |
| לקוח חדש | מערכת הצוות, "לקוחות" | — | לא נשלח לשרת. נשמר בדפדפן, וכך כתוב בטופס |

**למה לקוח נוצר עם ההזמנה הראשונה, ולא מטופס.** ב-Airtable, `Customers` הם מי שקנה ו-`Leads` הם מי שהתעניין. כרטיס לקוח נפתח בשרת כשמגיעה ההזמנה הראשונה עם מייל שלא מוכר (`order.create`), עם מזהה `CUST-` הבא. כך:
- אין כרטיס לקוח בלי קנייה.
- יש מסלול אחד שיוצר לקוח, ולכן לא נוצרים שני כרטיסים לאותו מייל.
- ליד עם אותו מייל מקושר ללקוח הקיים (`CustomerId`) ב-WF3.

פעולת `customer.create` לא נבנתה. טופס "לקוח חדש" במערכת הצוות נשאר להדגמה בדפדפן.
