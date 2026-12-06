// WF13 · order.create: חישוב ההזמנה מחדש בצד n8n.
// הקוד הזה רץ בצומת Code "חישוב ההזמנה" ב-WF13 (מצב Run Once for All Items).
// Why Code: המחירים והמשלוח מחושבים מחדש מטבלת Products ומכללי החנות. לא סומכים על מחיר שהגיע מהדפדפן.
// באותו מקום: איתור לקוח לפי מייל, מספר ORD/CUST הבא, ובדיקה שאותה הזמנה מהחנות לא נשמרת פעמיים.
// הבדיקות המקומיות: tests/wf13-order.test.js (כולל השוואה לכללי המשלוח ב-store-data.js).
//
// פלט: פריט אחד. route = 'create' (ליצור), 'existing' (כבר קיימת) או 'error'.

// אותם כללים כמו shippingMethods ו-freeShippingFrom ב-app/shared/js/store-data.js
const SHIPPING = {
  courier: { name: 'שליח עד הבית', price: 39, freeAbove: true },
  locker: { name: 'נקודת איסוף או לוקר', price: 25, freeAbove: false },
  express: { name: 'אקספרס, יום העסקים הבא', price: 69, freeAbove: false },
};
const FREE_FROM = 499;

const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);
const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const money = (n) => (Number.isInteger(n)
  ? n.toLocaleString('en-US')
  : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + ' ₪';
const nextId = (list, field, prefix) => {
  let max = 0;
  const re = new RegExp('^' + prefix + '(\\d+)$', 'u');
  for (const r of list) { const m = re.exec(text(r[field])); if (m) max = Math.max(max, Number(m[1])); }
  return prefix + String(max + 1).padStart(4, '0');
};
const todayIL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
// תוצאה עסקית (לא שגיאת מבנה): HTTP 200 עם ok:false, status:'rejected' וסיבה, כמו בחוזה (docs/api-contract.md §1)
const fail = (reason, message) => [{ json: { route: 'error', httpStatus: 200, response: { ok: false, status: 'rejected', reason, message } } }];

const req = $('בדיקת הבקשה').first().json.payload;
const products = new Map(rows('מוצרים').map((p) => [text(p.ProductId).toUpperCase(), p]));
const customers = rows('לקוחות');
const orders = rows('הזמנות');
const email = text(req.customer.email).toLowerCase();
const customer = customers.find((c) => text(c.Email).toLowerCase() === email) || null;

// 1. אותה הזמנה מהחנות כבר נשמרה? מחזירים אותה (אידמפוטנטי). מספר זהה של לקוח אחר = התנגשות, לא דריסה
const same = orders.find((o) => text(o.StoreOrderId) === req.storeOrderId);
if (same) {
  if (customer && text(same.CustomerId) === text(customer.CustomerId)) {
    return [{ json: { route: 'existing', httpStatus: 200, response: { ok: true, status: 'existing', orderId: same.OrderId, total: round2(same.Total) } } }];
  }
  return fail('conflict', 'מספר ההזמנה הזה כבר שמור אצלנו להזמנה אחרת. רעננו את העמוד ונסו שוב');
}

// 2. מחירים מ-Products בלבד
const lines = [];
for (const l of req.lines) {
  const p = products.get(l.sku);
  if (!p) return fail('unknown_product', 'אחד המוצרים בסל לא נמצא בקטלוג (' + l.sku + ')');
  const price = round2(p.Price);
  if (!(price > 0)) return fail('unknown_product', 'למוצר ' + l.sku + ' אין מחיר בקטלוג');
  lines.push({ sku: l.sku, qty: l.qty, price, name: text(p.Name) });
}
const subtotal = round2(lines.reduce((s, l) => s + l.price * l.qty, 0));
const ship = SHIPPING[req.shipping.method] || SHIPPING.courier;
const shipping = ship.freeAbove && subtotal >= FREE_FROM ? 0 : ship.price;
const total = round2(subtotal + shipping);

// 3. לקוח: קיים לפי מייל, או חדש עם CUST הבא
const customerId = customer ? text(customer.CustomerId) : nextId(customers, 'CustomerId', 'CUST-');
const newCustomer = customer ? null : {
  CustomerId: customerId,
  Name: req.customer.name,
  Email: email,
  Phone: req.customer.phone,
  Company: req.customer.company || '',
  Type: req.customer.company ? 'B2B' : 'B2C',
  City: req.customer.city,
  Notes: 'נוצר מהחנות דרך WF13 (' + req.storeOrderId + ')',
};

// 4. שורת הזמנה ב-Orders, באותה צורה כמו scripts/catalog_sync.py
const orderId = nextId(orders, 'OrderId', 'ORD-');
const textLines = lines.map((l) => l.sku + ' × ' + l.qty + ' · ' + money(l.price));
if (shipping) textLines.push('משלוח (' + ship.name + ') · ' + money(shipping));
const order = {
  OrderId: orderId,
  StoreOrderId: req.storeOrderId,
  CustomerId: customerId,
  ProductId: lines[0].sku,
  Quantity: lines[0].qty,
  UnitPrice: lines[0].price,
  Total: total,
  Lines: textLines.join('\n'),
  Status: 'New',
  OrderDate: todayIL,
};

return [{
  json: {
    route: 'create',
    httpStatus: 200,
    needCustomer: !!newCustomer,
    newCustomer,
    order,
    // בלי CustomerId בתשובה: התשובה לא מגלה אם המייל כבר היה לקוח
    response: { ok: true, status: 'created', orderId, total, subtotal, shipping },
  },
}];
