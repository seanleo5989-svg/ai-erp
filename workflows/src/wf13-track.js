// WF13 · order.track: מצב הזמנה לפי מייל + מספר הזמנה.
// הקוד הזה רץ בצומת Code "תשובת מעקב" ב-WF13 (מצב Run Once for All Items).
// Why Code: התשובה חייבת להיות זהה כשהמייל לא קיים, כשההזמנה לא קיימת וכשהם לא שייכים זה לזה,
// כדי שאי אפשר יהיה לבדוק דרך הטופס אם מייל מסוים הוא לקוח. הבדיקות: tests/wf13-public.test.js.

const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);
const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();
const STATUS = {
  New: 'התקבלה, ממתינה לתשלום',
  Paid: 'שולמה, בהכנה במחסן',
  Shipped: 'נשלחה',
  Delivered: 'נמסרה',
  Cancelled: 'בוטלה',
  Refunded: 'זוכתה',
};

const req = $('בדיקת הבקשה').first().json.payload;
const customers = rows('לקוח למעקב').filter((c) => text(c.Email).toLowerCase() === req.email);
const ids = new Set(customers.map((c) => text(c.CustomerId)).filter(Boolean));
const order = rows('הזמנה למעקב').find((o) => ids.has(text(o.CustomerId))
  && (req.orderId ? text(o.OrderId) === req.orderId : text(o.StoreOrderId) === req.storeOrderId));

if (!order) {
  return [{ json: { httpStatus: 200, response: { ok: true, status: 'not_found', message: 'לא מצאנו הזמנה שמתאימה לשני הפרטים יחד. בדקו את המייל ואת מספר ההזמנה' } } }];
}
const status = text(order.Status);
return [{
  json: {
    httpStatus: 200,
    response: {
      ok: true,
      status: 'found',
      order: {
        orderId: order.OrderId,
        storeOrderId: text(order.StoreOrderId),
        status,
        statusText: STATUS[status] || 'בטיפול',
        orderDate: text(order.OrderDate),
        total: Number(order.Total) || 0,
      },
    },
  },
}];
