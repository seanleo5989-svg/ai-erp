// בדיקות מקומיות לכללי WF1. מריצות את workflows/src/wf1-rules.js בלי n8n.
// הרצה:  node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'workflows', 'src', 'wf1-rules.js'), 'utf8');
const TODAY = '2026-12-01';

const DATA = {
  customers: [
    { id: 'recC3', CustomerId: 'CUST-0003', Name: 'דנה כהן' },
    { id: 'recC5', CustomerId: 'CUST-0005', Name: 'מיכל אברהם' },
  ],
  orders: [
    { id: 'recO2', OrderId: 'ORD-0002', CustomerId: 'CUST-0005', ProductId: 'PRD-0006', Quantity: 3, Total: 3870 },
    { id: 'recO5', OrderId: 'ORD-0005', CustomerId: 'CUST-0003', ProductId: 'PRD-0021', Quantity: 1, Total: 3490 },
    // מהקטלוג של 06.12: כמה מוצרים ומשלוח ב-Lines, והזמנות שבוטלו או הוחזרו
    { id: 'recO9', OrderId: 'ORD-0009', CustomerId: 'CUST-0005', ProductId: 'SE-PH-2001', Quantity: 1, Total: 6708, Status: 'Delivered',
      Lines: 'SE-PH-2001 × 1 · 5,490 ₪\nSE-AU-3002 × 1 · 1,149 ₪\nמשלוח (אקספרס, יום העסקים הבא) · 69 ₪' },
    { id: 'recO16', OrderId: 'ORD-0016', CustomerId: 'CUST-0005', ProductId: 'SE-LT-1005', Quantity: 1, Total: 19490, Status: 'Cancelled' },
    { id: 'recO17', OrderId: 'ORD-0017', CustomerId: 'CUST-0005', ProductId: 'SE-AU-3003', Quantity: 1, Total: 1715, Status: 'Refunded' },
  ],
  products: [
    { id: 'recP6', ProductId: 'PRD-0006', Name: "מסך 27 אינץ' ELN-View QHD" },
    { id: 'recP21', ProductId: 'PRD-0021', Name: "מחשב נייד 14 אינץ' ELN-Book Air" },
    { id: 'recPH1', ProductId: 'SE-PH-2001', Name: 'טלפון לדוגמה 1' },
    { id: 'recAU2', ProductId: 'SE-AU-3002', Name: 'אוזניות לדוגמה 2' },
  ],
};

// כך צומת Airtable (חיפוש) מחזיר רשומה בפועל: השדות בתוך fields (נבדק בהרצה 676, 02.12.2026)
const asAirtable = ({ id, ...fields }) => ({ id, createdTime: '2026-12-01T16:42:55.000Z', fields });

// מריץ את הקוד כמו בצומת Code: עם $(name).all() ו-DateTime של Luxon (כאן מדומה).
// ברירת המחדל היא הצורה האמיתית של Airtable. shape: 'flat' בודק שגם רשומה שטוחה נקראת.
function run(drafts, invoices = [], { shape = 'airtable' } = {}) {
  const wrap = (list) => (shape === 'flat' ? list : list.map(asAirtable));
  const nodes = {
    'טיוטה לבדיקה': drafts, // כבר שטוח: צומת Set לפני הקוד מנרמל את הטיוטה
    'כל הלקוחות': wrap(DATA.customers),
    'כל ההזמנות': wrap(DATA.orders),
    'כל המוצרים': wrap(DATA.products),
    'מסמכים קיימים': invoices.length ? wrap(invoices) : [{}], // alwaysOutputData מחזיר פריט ריק
  };
  const $ = (name) => ({ all: () => (nodes[name] || []).map((json) => ({ json })) });
  const DateTime = { now: () => ({ setZone: () => ({ toISODate: () => TODAY }) }) };
  return new Function('$', 'DateTime', CODE)($, DateTime).map((i) => i.json);
}

const draft = (over) => ({ recordId: 'recD1', DocType: 'TaxInvoiceReceipt', CustomerId: 'CUST-0005', ...over });

test('טיוטה מהזמנה: סכום, מע"מ, תיאור ומזהה נבנים לבד', () => {
  const [r] = run([draft({ OrderId: 'ORD-0002' })]);
  assert.equal(r.valid, true, r.reasons);
  assert.equal(r.Total, 3870);
  assert.equal(r.Amount, 3279.66);
  assert.equal(r.VatAmount, 590.34);
  assert.equal(r.VatRate, 0.18);
  assert.equal(r.description, "מסך 27 אינץ' ELN-View QHD × 3");
  assert.equal(r.invoiceId, 'DOC-0001');
  assert.equal(r.PaymentStatus, 'Paid');
  assert.equal(r.orderRecordId, 'recO2');
});

test('לקוח שלא קיים נדחה', () => {
  const [r] = run([draft({ CustomerId: 'CUST-0999', Total: 100, Description: 'x' })]);
  assert.equal(r.valid, false);
  assert.match(r.reasons, /CUST-0999 לא קיים/);
});

test('מספר רץ בטיוטה נדחה', () => {
  const [r] = run([draft({ InvoiceNumber: 1005, Total: 100, Description: 'x' })]);
  assert.equal(r.valid, false);
  assert.match(r.reasons, /InvoiceNumber חייב להיות ריק/);
});

test('הזמנה של לקוח אחר נדחית', () => {
  const [r] = run([draft({ OrderId: 'ORD-0005' })]);
  assert.equal(r.valid, false);
  assert.match(r.reasons, /שייכת ללקוח אחר/);
});

test('להזמנה כבר יש מסמך חי: נדחה. קבלה לאותה הזמנה: מותרת', () => {
  const existing = [{ id: 'recI1', InvoiceId: 'DOC-0001', OrderId: 'ORD-0002', DocType: 'TaxInvoice', Status: 'Issued', IssueDate: '2026-11-20' }];
  const [tax] = run([draft({ OrderId: 'ORD-0002' })], existing);
  assert.equal(tax.valid, false);
  assert.match(tax.reasons, /כבר יש מסמך מס \(DOC-0001\)/);
  const [receipt] = run([draft({ OrderId: 'ORD-0002', DocType: 'Receipt' })], existing);
  assert.equal(receipt.valid, true, receipt.reasons);
  assert.equal(receipt.VatRate, 0);
  assert.equal(receipt.Amount, 3870);
  assert.equal(receipt.invoiceId, 'DOC-0002');
});

test('מסמך שנדחה או נכשל לא חוסם טיוטה חדשה לאותה הזמנה', () => {
  const existing = [{ id: 'recI1', InvoiceId: 'DOC-0001', OrderId: 'ORD-0002', DocType: 'TaxInvoiceReceipt', Status: 'Rejected' }];
  const [r] = run([draft({ OrderId: 'ORD-0002' })], existing);
  assert.equal(r.valid, true, r.reasons);
});

test('תאריך מוקדם מהמסמך האחרון מאותו סוג נדחה, וגם תאריך בעתיד', () => {
  const existing = [{ id: 'recI1', InvoiceId: 'DOC-0001', DocType: 'TaxInvoiceReceipt', Status: 'Issued', IssueDate: '2026-11-25' }];
  const [back] = run([draft({ Total: 100, Description: 'x', IssueDate: '2026-11-20' })], existing);
  assert.equal(back.valid, false);
  assert.match(back.reasons, /מוקדם מהמסמך האחרון/);
  const [future] = run([draft({ Total: 100, Description: 'x', IssueDate: '2026-12-05' })]);
  assert.equal(future.valid, false);
  assert.match(future.reasons, /בעתיד/);
});

test('שתי טיוטות לאותה הזמנה באותה ריצה: השנייה נדחית', () => {
  const [a, b] = run([draft({ OrderId: 'ORD-0002' }), draft({ recordId: 'recD2', OrderId: 'ORD-0002' })]);
  assert.equal(a.valid, true, a.reasons);
  assert.equal(b.valid, false);
  assert.match(b.reasons, /יותר מטיוטה אחת/);
  assert.equal(b.invoiceId, 'DOC-0002');
});

test('סכום לפני מע"מ: המע"מ מחושב. לפני 2025 השיעור 17%', () => {
  const [r18] = run([draft({ DocType: 'TaxInvoice', Amount: 1000, Description: 'שירות' })]);
  assert.equal(r18.VatAmount, 180);
  assert.equal(r18.Total, 1180);
  assert.equal(r18.PaymentStatus, 'Unpaid');
  const [r17] = run([draft({ DocType: 'TaxInvoice', Amount: 1000, Description: 'שירות', IssueDate: '2024-12-31' })]);
  assert.equal(r17.VatRate, 0.17);
  assert.equal(r17.VatAmount, 170);
});

test('בלי סכום ובלי הזמנה: נדחה. סוג מסמך לא מוכר: נדחה', () => {
  const [r] = run([draft({ Description: 'x' })]);
  assert.equal(r.valid, false);
  assert.match(r.reasons, /חסר סכום/);
  const [t] = run([draft({ DocType: 'Invoice', Total: 10, Description: 'x' })]);
  assert.equal(t.valid, false);
  assert.match(t.reasons, /סוג מסמך/);
});

test('מזהה פנימי כפול נדחה', () => {
  const existing = [{ id: 'recI9', InvoiceId: 'DOC-0009', DocType: 'TaxInvoice', Status: 'Issued', IssueDate: '2026-11-01' }];
  const [r] = run([draft({ InvoiceId: 'DOC-0009', Total: 50, Description: 'x' })], existing);
  assert.equal(r.valid, false);
  assert.match(r.reasons, /DOC-0009 כבר קיים/);
});

test('רגרסיה 02.12: קבלה על הזמנה קיימת, בצורה האמיתית של Airtable, עוברת', () => {
  // בהרצה 676 הכללים קראו רשומות מקוננות כאילו הן שטוחות, והלקוח וההזמנה נראו "לא קיימים"
  const [r] = run([draft({ DocType: 'Receipt', OrderId: 'ORD-0002', Total: 698 })]);
  assert.equal(r.valid, true, r.reasons);
  assert.equal(r.VatRate, 0);
  assert.equal(r.Amount, 698);
  assert.equal(r.description, "מסך 27 אינץ' ELN-View QHD × 3");
  assert.equal(r.orderRecordId, 'recO2');
});

test('גם רשומות שטוחות נקראות נכון', () => {
  const [r] = run([draft({ OrderId: 'ORD-0002' })], [], { shape: 'flat' });
  assert.equal(r.valid, true, r.reasons);
  assert.equal(r.Total, 3870);
});

test('טיוטה שחזרה עם מזהה, ולידה טיוטה חדשה: המזהה החדש לא מתנגש', () => {
  // הקבלה נדחתה בהרצה 676 וקיבלה DOC-0001. אחרי החזרה ל-Draft היא לא ב"מסמכים קיימים"
  const [back, fresh] = run([
    draft({ recordId: 'recR', DocType: 'Receipt', OrderId: 'ORD-0002', Total: 698, InvoiceId: 'DOC-0001' }),
    draft({ recordId: 'recN', OrderId: 'ORD-0005', CustomerId: 'CUST-0003' }),
  ]);
  assert.equal(back.valid, true, back.reasons);
  assert.equal(back.invoiceId, 'DOC-0001');
  assert.equal(fresh.valid, true, fresh.reasons);
  assert.equal(fresh.invoiceId, 'DOC-0002');
});

test('מזהה בפורמט שגוי נדחה (באג שנמצא בסקירת C1)', () => {
  for (const bad of ['invoice-42', 'DOC-12', 'doc-0001', 'DOC-00A1']) {
    const [r] = run([draft({ InvoiceId: bad, Total: 10, Description: 'x' })]);
    assert.equal(r.valid, false, bad);
    assert.match(r.reasons, /לא בפורמט DOC-0000/);
  }
  const [ok] = run([draft({ InvoiceId: 'DOC-0042', Total: 10, Description: 'x' })]);
  assert.equal(ok.valid, true, ok.reasons);
});

test('שתי טיוטות עם אותו מזהה באותה ריצה: שתיהן נדחות', () => {
  const rs = run([
    draft({ recordId: 'recA', Total: 10, Description: 'x', InvoiceId: 'DOC-0007' }),
    draft({ recordId: 'recB', Total: 10, Description: 'y', InvoiceId: 'DOC-0007' }),
  ]);
  for (const r of rs) assert.match(r.reasons, /DOC-0007 כבר קיים/);
});

test('כלל 10: הזמנה שבוטלה או שהכסף עליה הוחזר נדחית, בכל סוג מסמך', () => {
  for (const DocType of ['TaxInvoice', 'TaxInvoiceReceipt', 'Receipt']) {
    const [cancelled] = run([draft({ DocType, OrderId: 'ORD-0016' })]);
    assert.equal(cancelled.valid, false, DocType);
    assert.match(cancelled.reasons, /ORD-0016 בוטלה/u);
    assert.match(cancelled.reasons, /חשבונית זיכוי/u);
    const [refunded] = run([draft({ DocType, OrderId: 'ORD-0017' })]);
    assert.equal(refunded.valid, false, DocType);
    assert.match(refunded.reasons, /הכסף עליה הוחזר/u);
  }
});

test('הזמנה עם כמה מוצרים: התיאור כולל כל מוצר בשמו ואת שורת המשלוח', () => {
  const [r] = run([draft({ OrderId: 'ORD-0009' })]);
  assert.equal(r.valid, true, r.reasons);
  assert.equal(r.description, 'טלפון לדוגמה 1 × 1\nאוזניות לדוגמה 2 × 1\nמשלוח (אקספרס, יום העסקים הבא)');
  assert.equal(r.Total, 6708);
});
