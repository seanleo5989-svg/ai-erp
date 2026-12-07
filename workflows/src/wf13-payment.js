// WF13 · payment.confirmed (הדמיה): האם מותר לסמן את ההזמנה כשולמה?
// הקוד הזה רץ בצומת Code "בדיקת התשלום" ב-WF13 (מצב Run Once for All Items).
// Why Code: טבלת המצבים של docs/api-contract.md §2.2 (סכום באגורות, מצב ההזמנה, txId זהה או אחר,
// סימון PAY:<txId> בשורה הראשונה של Notes) והכנת טיוטת המסמך. בצמתי IF זה היה עץ של 8 צמתים ויותר.
// הבדיקות המקומיות: tests/wf13-payment.test.js.
//
// פלט: פריט אחד. route:
//   'pay'   ממשיכים: כותבים סימון, קוראים שוב, מסמנים Paid ויוצרים טיוטה ב-Invoices
//   'alert' נדחה ונרשם: ErrorLog + משימה בעדיפות גבוהה (amount_mismatch / double_payment / order_not_payable)
//   'done'  תשובה בלבד (duplicate, או הזמנה שלא נמצאה)
//   'pay' עם resume: ניסיון חוזר אחרי שההזמנה כבר Paid אבל הטיוטה ב-Invoices נכשלה. משלימים את הטיוטה

const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);
const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();
const cents = (n) => Math.round(Number(n) * 100);
const todayIL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const LIVE = ['Draft', 'Queued', 'Processing', 'Issued'];

const req = $('בדיקת הבקשה').first().json.payload;
const order = rows('ההזמנה לתשלום')[0] || null;
const customer = rows('לקוח ההזמנה')[0] || null;
const invoices = rows('מסמכים להזמנה');
const marker = 'PAY:' + req.txId;
const firstLine = (notes) => text(String(notes || '').split('\n')[0]);

const reply = (route, response, extra) => [{ json: Object.assign({ route, httpStatus: 200, response }, extra || {}) }];

// הזמנה לא קיימת, או שהמייל לא של הלקוח שלה: אותה תשובה, בלי לגלות מה מהשניים
if (!order || !customer || text(customer.Email).toLowerCase() !== req.email || text(order.CustomerId) !== text(customer.CustomerId)) {
  return reply('done', { ok: false, status: 'rejected', reason: 'order_not_found', message: 'לא מצאנו הזמנה מתאימה לפרטים האלה' });
}

const status = text(order.Status);
const mark = firstLine(order.Notes);
const alert = (reason, message, summary) => reply('alert', { ok: false, status: 'rejected', reason, orderId: order.OrderId, message }, {
  errorLog: {
    Summary: summary,
    Workflow: 'WF13 API לאפליקציה',
    Node: 'בדיקת התשלום',
    Message: 'סיבה: ' + reason + '. סכום שהתקבל: ' + req.amount + ' ₪, סכום ההזמנה: ' + order.Total + ' ₪, txId: ' + req.txId + ', מצב: ' + status,
    RecordRef: order.OrderId,
    Severity: 'High',
    Status: 'Open',
  },
  task: {
    Title: 'לבדוק תשלום בהזמנה ' + order.OrderId + ' (' + reason + ')',
    Status: 'Open',
    DueDate: todayIL,
    Priority: 'High',
    RelatedId: order.OrderId,
    Notes: 'נפתח אוטומטית ב-WF13. אין החזר כספי אוטומטי בגרסה 1: בודקים מול ספק הסליקה ומחליטים ידנית.',
  },
});

const hasDoc = invoices.some((i) => LIVE.includes(text(i.Status)) && text(i.DocType) !== 'Receipt');
const business = !!text(customer.Company);
const description = text(order.Lines) || (order.ProductId + ' × ' + (order.Quantity || 1));
const draftFor = () => ({
  DocType: business ? 'TaxInvoice' : 'TaxInvoiceReceipt',
  CustomerId: order.CustomerId,
  OrderId: order.OrderId,
  Description: description,
  Total: Number(order.Total),
  PaymentStatus: 'Paid',
  Status: 'Draft',
});
const oldNotes = String(order.Notes || '');

// 1. מצב ההזמנה ומניעת כפילות. Paid עם אותו txId = כבר טופל, בלי כתיבה שנייה ובלי מסמך שני
if (status === 'Paid') {
  if (mark === marker && !hasDoc) {
    // ניסיון חוזר אחרי שההזמנה סומנה Paid אבל הטיוטה ב-Invoices לא נשמרה: משלימים רק את הטיוטה
    return reply('pay', { ok: true, status: 'paid', orderId: order.OrderId, invoice: 'draft' }, {
      recordId: order.id, marker, notes: oldNotes, resume: true, needInvoice: true, invoice: draftFor(),
    });
  }
  if (mark === marker) return reply('done', { ok: true, status: 'duplicate', orderId: order.OrderId, message: 'התשלום כבר נקלט' });
  return alert('double_payment', 'ההזמנה כבר שולמה בעסקה אחרת. הצוות יבדוק ויחזור אליך', 'תשלום כפול להזמנה ' + order.OrderId);
}
if (status !== 'New') {
  return alert('order_not_payable', 'ההזמנה לא במצב שאפשר לשלם בו', 'תשלום להזמנה שלא ממתינה לתשלום: ' + order.OrderId + ' (' + status + ')');
}
// New, אבל בשורה הראשונה סימון של עסקה אחרת: תשלום אחר באמצע הקליטה
if (mark.startsWith('PAY:') && mark !== marker) {
  return alert('double_payment', 'יש כבר תשלום אחר בקליטה להזמנה הזאת. הצוות יבדוק ויחזור אליך', 'שני תשלומים במקביל להזמנה ' + order.OrderId);
}

// 2. סכום: באגורות, בלי תשלום חלקי
if (cents(req.amount) !== cents(order.Total)) {
  return alert('amount_mismatch', 'הסכום ששולם לא תואם לסכום ההזמנה. הצוות יבדוק ויחזור אליך', 'סכום תשלום שגוי בהזמנה ' + order.OrderId);
}

// 3. טיוטת מסמך: לקוח פרטי = חשבונית מס/קבלה. לקוח עסקי (יש Company) = חשבונית מס ששולמה
const invoice = hasDoc ? null : draftFor();
return reply('pay', { ok: true, status: 'paid', orderId: order.OrderId, invoice: invoice ? 'draft' : 'exists' }, {
  recordId: order.id,
  marker,
  // הסימון כבר שם (ניסיון חוזר אחרי כשל באמצע): לא מוסיפים אותו שוב
  notes: mark === marker ? oldNotes : marker + (oldNotes ? '\n' + oldNotes : ''),
  needInvoice: !!invoice,
  invoice,
});
