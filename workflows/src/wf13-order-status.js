// WF13 · order.status: שינוי מצב הזמנה מהצוות, רק במעברים המותרים.
// הקוד הזה רץ בצומת Code "בדיקת מעבר סטטוס" ב-WF13 (מצב Run Once for All Items).
// Why Code: טבלת מעברים אחת, ועוד הכנת טיוטת מסמך כשהצוות מאשר תשלום (למשל העברה בנקאית).
// הבדיקות: tests/wf13-staff.test.js.
//
// פלט: route 'update' (מעדכנים, ואולי יוצרים טיוטה) או 'done' (תשובה בלבד).

const NEXT = {
  New: ['Paid', 'Cancelled'],
  Paid: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: ['Refunded'],
};
const LIVE = ['Draft', 'Queued', 'Processing', 'Issued'];
const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);
const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();

const req = $('בדיקת בקשת צוות').first().json.payload;
const order = rows('הזמנה לעדכון')[0] || null;
const customer = rows('לקוח להזמנה לעדכון')[0] || null;
const invoices = rows('מסמכים להזמנה לעדכון');

if (!order) return [{ json: { route: 'done', httpStatus: 200, response: { ok: false, status: 'rejected', reason: 'order_not_found', message: 'ההזמנה ' + req.orderId + ' לא נמצאה' } } }];
const from = text(order.Status);
if (!(NEXT[from] || []).includes(req.status)) {
  return [{ json: { route: 'done', httpStatus: 200, response: { ok: false, status: 'rejected', reason: 'bad_transition', orderId: order.OrderId, from, message: 'אי אפשר לעבור מ-' + (from || 'ללא מצב') + ' ל-' + req.status + '. מותר: ' + ((NEXT[from] || []).join(' / ') || 'אין מעבר') } } }];
}

// אישור תשלום ידני (New→Paid): כמו בתשלום מהחנות, טיוטת מסמך אחת להזמנה. WF1 מאמת ומפיק
let invoice = null;
if (from === 'New' && req.status === 'Paid') {
  const hasDoc = invoices.some((i) => LIVE.includes(text(i.Status)) && text(i.DocType) !== 'Receipt');
  if (!hasDoc) {
    invoice = {
      DocType: customer && text(customer.Company) ? 'TaxInvoice' : 'TaxInvoiceReceipt',
      CustomerId: order.CustomerId,
      OrderId: order.OrderId,
      Description: text(order.Lines) || (order.ProductId + ' × ' + (order.Quantity || 1)),
      Total: Number(order.Total),
      PaymentStatus: 'Paid',
      Status: 'Draft',
    };
  }
}
return [{
  json: {
    route: 'update',
    httpStatus: 200,
    recordId: order.id,
    status: req.status,
    needInvoice: !!invoice,
    invoice,
    response: { ok: true, status: 'updated', orderId: order.OrderId, from, to: req.status, invoice: invoice ? 'draft' : 'none' },
  },
}];
