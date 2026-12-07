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
| 400 | מבנה שגוי או פעולה לא מוכרת (`invalid`, `too_large`, `unknown_action`) |
| 403 | מקור לא מורשה, או קוד צוות חסר או שגוי |
| 429 | יותר מדי בקשות, או שהצ'אט הגיע למכסה היומית (ההודעה מפנה ל"נציג אנושי") |
| 503 | הצ'אט לא זמין |

בתשובות אין פרטים פנימיים ואין הודעות שגיאה טכניות.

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
