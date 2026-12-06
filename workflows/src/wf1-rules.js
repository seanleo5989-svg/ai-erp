// WF1 · בדיקת כללים לטיוטות של מסמכי מס.
// הקוד הזה רץ בצומת Code "בדיקת כללים" ב-WF1 (מצב Run Once for All Items).
// Why Code: עשרה כללים שמצליבים ארבע טבלאות (לקוחות, הזמנות, מוצרים, מסמכים) ומחזירים רשימת סיבות אחת.
// בצמתים מוכנים זה היה דורש יותר מעשרה צמתי IF ומיזוגים.
// הבדיקות המקומיות: tests/wf1-rules.test.js (מריצות את אותו קובץ עם נתונים בדויים).

const TYPES = ['TaxInvoice', 'TaxInvoiceReceipt', 'Receipt'];
const LIVE = ['Queued', 'Processing', 'Issued'];
// הזמנה שבוטלה או שהכסף עליה הוחזר: לא מפיקים עליה מסמך חדש (כלל 10)
const CLOSED = { Cancelled: 'בוטלה', Refunded: 'הכסף עליה הוחזר' };
const today = DateTime.now().setZone('Asia/Jerusalem').toISODate();

// צומת Airtable (חיפוש) מחזיר { id, createdTime, fields: {...} }. משטחים, כדי שהכללים יקראו שדות ישירות.
// נבדק בהרצה אמיתית 02.12.2026: בלי זה כל לקוח והזמנה נראו "לא קיימים".
const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);
const customers = new Map(rows('כל הלקוחות').map((c) => [c.CustomerId, c]));
const orders = new Map(rows('כל ההזמנות').map((o) => [o.OrderId, o]));
const products = new Map(rows('כל המוצרים').map((p) => [p.ProductId, p]));
const invoices = rows('מסמכים קיימים');

const lastIssueDate = {};
let maxDoc = 0;
for (const inv of invoices) {
  if (inv.Status === 'Issued' && inv.IssueDate) {
    const prev = lastIssueDate[inv.DocType];
    if (!prev || inv.IssueDate > prev) lastIssueDate[inv.DocType] = inv.IssueDate;
  }
  const m = /^DOC-(\d+)$/.exec(inv.InvoiceId || '');
  if (m) maxDoc = Math.max(maxDoc, Number(m[1]));
}

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const vatRateFor = (isoDate) => (isoDate < '2025-01-01' ? 0.17 : 0.18);
const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();

// טיוטה שנדחתה ותוקנה חוזרת עם המזהה שלה. סופרים גם את המזהים של הטיוטות, כדי שמזהה חדש לא יתנגש בהם
const drafts = $('טיוטה לבדיקה').all().map((i) => i.json);
for (const d of drafts) {
  const m = /^DOC-(\d+)$/.exec(text(d.InvoiceId));
  if (m) maxDoc = Math.max(maxDoc, Number(m[1]));
}

const out = [];
const seenOrders = new Set();

for (const draft of drafts) {
  const reasons = [];
  const docType = text(draft.DocType);
  const customerId = text(draft.CustomerId);
  const orderId = text(draft.OrderId);

  // 1. סוג מסמך
  if (!TYPES.includes(docType)) reasons.push('סוג מסמך חסר או לא מוכר (TaxInvoice / TaxInvoiceReceipt / Receipt)');

  // 2. המספר הרץ נקבע רק בהפקה
  if (text(draft.InvoiceNumber)) reasons.push('InvoiceNumber חייב להיות ריק בטיוטה. המספר נקבע רק בתור ההפקה');

  // 3. לקוח קיים
  if (!/^CUST-\d{4}$/.test(customerId)) reasons.push('CustomerId חסר או לא בפורמט CUST-0000');
  else if (!customers.has(customerId)) reasons.push('הלקוח ' + customerId + ' לא קיים בטבלת Customers');

  // 4. הזמנה: קיימת, של אותו לקוח, ואין לה כבר מסמך מס חי
  let order = null;
  if (orderId) {
    order = orders.get(orderId) || null;
    if (!order) {
      reasons.push('ההזמנה ' + orderId + ' לא קיימת');
    } else {
      if (order.CustomerId !== customerId) reasons.push('ההזמנה ' + orderId + ' שייכת ללקוח אחר (' + order.CustomerId + ')');
      if (docType !== 'Receipt') {
        const other = invoices.find((i) => i.OrderId === orderId && i.id !== draft.recordId && LIVE.includes(i.Status) && i.DocType !== 'Receipt');
        if (other) reasons.push('להזמנה ' + orderId + ' כבר יש מסמך מס (' + (other.InvoiceId || other.id) + ')');
        if (seenOrders.has(orderId)) reasons.push('יותר מטיוטה אחת להזמנה ' + orderId + ' באותה ריצה');
        seenOrders.add(orderId);
      }
      // 10. הזמנה שבוטלה או הוחזרה. מסמך שכבר הופק מבטלים בחשבונית זיכוי, שהמערכת הזו לא מפיקה
      const closed = CLOSED[text(order.Status)];
      if (closed) {
        reasons.push('ההזמנה ' + orderId + ' ' + closed + ' (' + text(order.Status) + '). לא מפיקים עליה מסמך חדש. אם כבר הופק מסמך, מבטלים אותו בחשבונית זיכוי, ידנית מול רואה החשבון');
      }
    }
  }

  // 5. תאריך: לא בעתיד, ולא מוקדם מהמסמך האחרון מאותו סוג
  const issueDate = text(draft.IssueDate);
  if (issueDate) {
    if (issueDate > today) reasons.push('תאריך ההפקה בעתיד');
    if (lastIssueDate[docType] && issueDate < lastIssueDate[docType]) {
      reasons.push('התאריך מוקדם מהמסמך האחרון מאותו סוג (' + lastIssueDate[docType] + ')');
    }
  }

  // 6. סכומים ומע"מ. Total (כולל מע"מ) הוא המקור. בלי סכום, לוקחים מההזמנה
  const rate = docType === 'Receipt' ? 0 : vatRateFor(issueDate || today);
  let total = Number(draft.Total) || 0;
  let amount = Number(draft.Amount) || 0;
  if (!total && !amount && order) total = Number(order.Total) || 0;
  let vat = 0;
  if (total > 0) {
    amount = docType === 'Receipt' ? total : round2(total / (1 + rate));
    vat = round2(total - amount);
  } else if (amount > 0) {
    vat = round2(amount * rate);
    total = round2(amount + vat);
  } else {
    reasons.push('חסר סכום: Total (כולל מע"מ) או Amount (לפני מע"מ)');
  }

  // 7. תיאור. בלי תיאור, נבנה מההזמנה: שורה לכל מוצר (מ-Lines, אם יש), ושורת המשלוח כמו שהיא
  let description = text(draft.Description);
  if (!description && order) {
    const nameOf = (id) => {
      const product = products.get(id);
      return product && product.Name ? product.Name : id;
    };
    const lines = text(order.Lines)
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const m = /^([A-Z0-9][A-Z0-9-]+)\s*×\s*(\d+)/u.exec(line);
        return m ? nameOf(m[1]) + ' × ' + m[2] : line.split(' · ')[0];
      });
    description = lines.length ? lines.join('\n') : nameOf(order.ProductId) + ' × ' + (order.Quantity || 1);
  }
  if (!description) reasons.push('חסר תיאור (Description)');

  // 8. מצב תשלום: חשבונית מס/קבלה וקבלה הן תמיד על תשלום שהתקבל
  const paymentStatus = docType === 'TaxInvoice' ? (draft.PaymentStatus === 'Paid' ? 'Paid' : 'Unpaid') : 'Paid';

  // 9. מזהה פנימי: נוצר אם חסר, חייב להיות בצורה DOC-0000, ואסור כפול
  let invoiceId = text(draft.InvoiceId);
  if (!invoiceId) {
    maxDoc += 1;
    invoiceId = 'DOC-' + String(maxDoc).padStart(4, '0');
  } else if (!/^DOC-\d{4,}$/.test(invoiceId)) {
    // נמצא בסקירת Codex (C1): בלי הבדיקה הזו "invoice-42" עבר כתקין
    reasons.push('המזהה ' + invoiceId + ' לא בפורמט DOC-0000. אפשר להשאיר ריק, והמערכת תיצור מזהה');
  } else if (
    invoices.some((i) => i.InvoiceId === invoiceId && i.id !== draft.recordId) ||
    drafts.some((o) => o !== draft && text(o.InvoiceId) === invoiceId)
  ) {
    reasons.push('המזהה ' + invoiceId + ' כבר קיים במסמך אחר');
  }

  out.push({
    json: {
      recordId: draft.recordId,
      invoiceId,
      docType,
      customerId,
      orderId,
      orderRecordId: order ? order.id : '',
      description,
      Amount: round2(amount),
      VatRate: rate,
      VatAmount: round2(vat),
      Total: round2(total),
      PaymentStatus: paymentStatus,
      valid: reasons.length === 0,
      reasons: reasons.join('; '),
    },
  });
}

return out;
