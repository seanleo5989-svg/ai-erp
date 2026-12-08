// בדיקות מקומיות ל-WF9 (בוט המנהל בטלגרם): כל המספרים בדוחות.
// הנתונים: airtable/seed.json (לקוחות, הזמנות, לידים, משימות) בפורמט של Airtable v2.2 ({ id, createdTime, fields }),
// ועוד חשבוניות ושגיאות בדויות, כי ב-seed אין מסמכי מס (הם נוצרים בתהליך האמיתי).
// "היום" קבוע: 06.12.2026, שעון ישראל.
// הרצה:  node --test --test-isolation=none "tests/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPORT = fs.readFileSync(path.join(__dirname, '..', 'workflows', 'src', 'wf9-report.js'), 'utf8');
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'airtable', 'seed.json'), 'utf8'));
const TODAY = '2026-12-06';
const DT = { now: () => ({ setZone: (z) => { assert.equal(z, 'Asia/Jerusalem'); return { toISODate: () => TODAY }; } }) };

// '@today-3' ← תאריך יחסי ל-TODAY, כמו ב-scripts/airtable_setup.py
const rel = (v) => {
  if (typeof v !== 'string' || !v.startsWith('@today')) return v;
  const d = new Date(TODAY + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(v.slice(6) || 0));
  return d.toISOString().slice(0, 10);
};
const asAirtable = (prefix) => (fields, i) => ({
  id: `rec${prefix}${String(i + 1).padStart(3, '0')}`,
  createdTime: fields.Created || '2026-12-01T08:00:00.000Z',
  fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, rel(v)])),
});
const name = (id) => SEED.Customers.find((c) => c.CustomerId === id).Name;

const INVOICES = [
  { InvoiceId: 'DOC-0001', InvoiceNumber: 1001, DocType: 'TaxInvoice', CustomerId: 'CUST-0001', Total: 1790, Status: 'Issued', PaymentStatus: 'Unpaid', IssueDate: '2026-11-20' },
  { InvoiceId: 'DOC-0002', InvoiceNumber: 1002, DocType: 'TaxInvoice', CustomerId: 'CUST-0008', Total: 9380.4, Status: 'Issued', PaymentStatus: 'Paid', IssueDate: '2026-12-01' },
  { InvoiceId: 'DOC-0003', InvoiceNumber: 1003, DocType: 'TaxInvoice', CustomerId: 'CUST-0001', Total: 3890, Status: 'Issued', PaymentStatus: 'Unpaid', IssueDate: '2026-12-04' },
  { InvoiceId: 'DOC-0004', InvoiceNumber: 1001, DocType: 'Receipt', CustomerId: 'CUST-0001', Total: 1790, Status: 'Issued', PaymentStatus: 'Paid', IssueDate: '2026-12-05' },
  { InvoiceId: 'DOC-0005', InvoiceNumber: 1001, DocType: 'TaxInvoiceReceipt', CustomerId: 'CUST-0003', Total: 2390, Status: 'Issued', PaymentStatus: 'Paid', IssueDate: '2026-12-06' },
  { InvoiceId: 'DOC-0006', InvoiceNumber: 1004, DocType: 'TaxInvoice', CustomerId: 'CUST-0005', Total: 13257, Status: 'Issued', PaymentStatus: 'Unpaid', IssueDate: '2026-12-06' },
  { InvoiceId: 'DOC-0007', DocType: 'TaxInvoice', CustomerId: 'CUST-0010', Total: 14059, Status: 'Draft', PaymentStatus: 'Unpaid' },
  { InvoiceId: 'DOC-0008', DocType: 'TaxInvoice', CustomerId: 'CUST-0012', Total: 5315, Status: 'Rejected', PaymentStatus: 'Unpaid', ErrorReason: 'סכום שלילי' },
].map(asAirtable('I'));
const ERRORS = [
  { Summary: 'ההפקה נכשלה: PDF.co לא ענה', Workflow: 'AI-ERP · WF8 תור ההפקה (מפיק PDF)', Node: 'המרה ל-PDF', Severity: 'High', Status: 'Open', Created: '2026-12-05T22:30:00.000Z' },
  { Summary: 'ליד לא נשמר: בלי מייל', Workflow: 'AI-ERP · WF3 קליטת ליד חדש', Node: 'בדיקת הליד', Severity: 'Low', Status: 'Open', Created: '2026-12-04T09:00:00.000Z' },
  { Summary: 'תקלה ישנה שטופלה', Workflow: 'AI-ERP · WF1 אימות', Severity: 'Low', Status: 'Resolved', Created: '2026-11-30T09:00:00.000Z' },
].map(asAirtable('E'));
const TABLES = {
  'חשבוניות': INVOICES,
  'לקוחות': SEED.Customers.map(asAirtable('C')),
  'הזמנות': SEED.Orders.map(asAirtable('O')),
  'לידים': SEED.Leads.map(asAirtable('L')),
  'משימות': SEED.Tasks.map(asAirtable('T')),
  'שגיאות': ERRORS,
};
const EMPTY = [{}]; // מה ש-Airtable מחזיר עם alwaysOutputData כשאין שורות

const node = (items) => ({ all: () => items.map((json) => ({ json })), first: () => ({ json: items[0] }) });
function report(command, { tables = {}, ctx = {} } = {}) {
  const nodes = { 'פקודה לדוח': [{ route: 'report', mode: 'owner', chatId: '111222333', command, source: 'telegram', ...ctx }], ...TABLES, ...tables };
  const out = new Function('$', 'DateTime', REPORT)((n) => {
    if (!(n in nodes)) throw new Error('צומת לא מוכר: ' + n);
    return node(nodes[n]);
  }, DT);
  return out;
}
const reply = (command, opts) => {
  const out = report(command, opts);
  assert.equal(out.length, 1);
  return out[0].json.replyText;
};

test('/revenue: חשבוניות מס וחשבוניות מס/קבלה שהופקו החודש. בלי קבלה, בלי טיוטה ובלי נובמבר', () => {
  const t = reply('revenue');
  // 9,380.4 + 3,890 + 2,390 + 13,257 = 28,917.4 ← מעוגל
  assert.match(t, /<b>💰 הכנסות דצמבר 2026<\/b> · 01\/12\/2026–06\/12\/2026/);
  assert.match(t, /סה״כ: 28,917 ₪ · 4 מסמכים/);
  assert.match(t, /מתוכם היום: 15,647 ₪/);
  assert.match(t, /קבלות לא נספרות/);
});

test('/revenue בחודש ריק: הודעה ברורה, לא 0 ₪ מבלבל', () => {
  const november = INVOICES.map((r) => ({ ...r, fields: { ...r.fields, IssueDate: r.fields.IssueDate ? '2026-11-15' : undefined } }));
  const t = reply('revenue', { tables: { 'חשבוניות': november } });
  assert.match(t, /הכנסות דצמבר 2026/);
  assert.match(t, /עוד אין הכנסות החודש: לא הופקה חשבונית מס מאז 01\/12\/2026\./);
  assert.doesNotMatch(t, /סה״כ/);
  const today = reply('today', { tables: { 'חשבוניות': EMPTY } });
  assert.match(today, /הכנסות היום: 0 ₪ · מתחילת החודש: 0 ₪/);
});

test('/revenue: מסמך עם תאריך עתידי באותו חודש לא נספר', () => {
  const future = asAirtable('F')({ DocType: 'TaxInvoice', CustomerId: 'CUST-0002', Total: 1000, Status: 'Issued', PaymentStatus: 'Paid', IssueDate: '2026-12-20' }, 0);
  assert.match(reply('revenue', { tables: { 'חשבוניות': [...INVOICES, future] } }), /סה״כ: 28,917 ₪/);
});

test('/open: רק חשבוניות מס שהופקו ולא שולמו, הישנה ראשונה', () => {
  const t = reply('open');
  assert.match(t, /<b>🧾 חשבוניות מס פתוחות: 3 · 18,937 ₪<\/b>/);
  const lines = t.split('\n').slice(1);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], `• מס' 1001 · ${name('CUST-0001')} · 1,790 ₪ · 20/11/2026`);
  assert.equal(lines[1], `• מס' 1003 · ${name('CUST-0001')} · 3,890 ₪ · 04/12/2026`);
  assert.equal(lines[2], `• מס' 1004 · ${name('CUST-0005')} · 13,257 ₪ · 06/12/2026`);
  assert.doesNotMatch(t, /14,059|5,315/, 'טיוטה ונדחה לא חוב');
});

test('/debts: מקובץ לפי לקוח, הגדול ראשון, עם החשבונית הישנה', () => {
  const t = reply('debts');
  assert.match(t, /<b>👥 חובות לפי לקוח: 2 לקוחות · 18,937 ₪<\/b>/);
  const lines = t.split('\n').slice(1);
  assert.equal(lines[0], `• ${name('CUST-0005')} · 13,257 ₪ · חשבונית אחת · הישנה מ-06/12/2026`);
  assert.equal(lines[1], `• ${name('CUST-0001')} · 5,680 ₪ · 2 חשבוניות · הישנה מ-20/11/2026`);
});

test('/open ו-/debts בלי חובות', () => {
  assert.match(reply('open', { tables: { 'חשבוניות': EMPTY } }), /אין\. כל חשבוניות המס שהופקו שולמו/);
  assert.match(reply('debts', { tables: { 'חשבוניות': EMPTY } }), /אין חובות פתוחים/);
});

test('/leads: לפי סטטוס, מ-seed', () => {
  const t = reply('leads');
  assert.equal(t, '<b>🎯 לידים לפי סטטוס: 16</b>\nחדשים: 5\nפנינו אליהם: 2\nענו לנו: 2\nנסגרו (לקוחות): 4\nלא רלוונטיים: 2\nכפולים: 1');
});

test('/tasks: משימות שלא הושלמו, לפי תאריך ודחיפות, עם איחור', () => {
  const t = reply('tasks');
  assert.match(t, /<b>✅ משימות פתוחות: 6<\/b> · להיום: 2 · באיחור: 0/);
  const lines = t.split('\n').slice(1);
  assert.equal(lines.length, 6);
  assert.match(lines[0], /^• 06\/12\/2026 · להתקשר לגלעד נחום .* · דחוף$/);
  assert.match(lines[1], /^• 06\/12\/2026 · לשלוח הצעת מחיר/);
  assert.match(t, /ORD-0010 · בטיפול/);
  assert.doesNotMatch(t, /לסגור החזר כספי/, 'Done לא מוצג');
  const late = asAirtable('X')({ Title: 'משימה שפספסנו', Status: 'Open', DueDate: '@today-2', Priority: 'Low' }, 0);
  const t2 = reply('tasks', { tables: { 'משימות': [...TABLES['משימות'], late] } });
  assert.match(t2, /באיחור: 1/);
  assert.match(t2.split('\n')[1], /^• ⏰ 04\/12\/2026 · משימה שפספסנו · נמוך$/);
});

test('/errors: רק פתוחות, החדשה ראשונה, תאריך לפי שעון ישראל', () => {
  const t = reply('errors');
  assert.match(t, /<b>🚨 שגיאות פתוחות: 2<\/b>/);
  const lines = t.split('\n').slice(1);
  // 22:30 UTC ב-05.12 = 00:30 ב-06.12 בישראל
  assert.equal(lines[0], '• 06/12/2026 · WF8 · ההפקה נכשלה: PDF.co לא ענה · חמורה');
  assert.equal(lines[1], '• 04/12/2026 · WF3 · ליד לא נשמר: בלי מייל');
  assert.doesNotMatch(t, /טופלה/);
  assert.match(reply('errors', { tables: { 'שגיאות': EMPTY } }), /אין שגיאות פתוחות/);
});

test('/orders: New ו-Paid בלבד, הוותיקה ראשונה', () => {
  const t = reply('orders');
  // ORD-0012 3,890 + ORD-0013 14,059 + ORD-0014 9,380 + ORD-0015 5,315
  assert.match(t, /<b>📦 הזמנות שעוד לא נשלחו: 4 · 32,644 ₪<\/b>/);
  const lines = t.split('\n').slice(1);
  assert.equal(lines[0], `• ORD-0012 · ${name('CUST-0001')} · 3,890 ₪ · שולמה, לשלוח · 04/12/2026`);
  assert.equal(lines[3], `• ORD-0015 · ${name('CUST-0012')} · 5,315 ₪ · ממתינה לתשלום · 06/12/2026`);
  assert.doesNotMatch(t, /ORD-0016|ORD-0010/, 'מבוטלת ונשלחה לא ממתינות');
});

test('/today: כל המספרים יחד, מאותם חישובים', () => {
  const t = reply('today');
  assert.equal(t, [
    '<b>📊 סיכום היום · 06/12/2026</b>',
    '💰 הכנסות היום: 15,647 ₪ · מתחילת החודש: 28,917 ₪',
    '📦 הזמנות היום: 1 · ממתינות למשלוח: 4',
    '🧾 חשבוניות מס פתוחות: 3 · 18,937 ₪',
    '🎯 לידים חדשים: 5',
    '✅ משימות פתוחות: 6 · להיום: 2 · באיחור: 0',
    '🚨 שגיאות פתוחות: 2',
  ].join('\n'));
});

test('כל הטבלאות ריקות: אף דוח לא נופל', () => {
  const empty = Object.fromEntries(Object.keys(TABLES).map((k) => [k, EMPTY]));
  for (const c of ['today', 'revenue', 'open', 'debts', 'leads', 'tasks', 'errors', 'orders']) {
    const t = reply(c, { tables: empty });
    assert.ok(t.length > 10, c);
    assert.doesNotMatch(t, /undefined|NaN/, c);
  }
});

test('טקסט מהטבלאות עובר esc: שם או משימה עם תגיות לא שוברים את ה-HTML של טלגרם', () => {
  const evil = asAirtable('Z')({ Title: '<b>דחוף</b> & <script>x</script>', Status: 'Open', DueDate: '@today', Priority: 'Normal' }, 0);
  const t = reply('tasks', { tables: { 'משימות': [evil] } });
  assert.match(t, /&lt;b&gt;דחוף&lt;\/b&gt; &amp; &lt;script&gt;x&lt;\/script&gt;/);
  assert.equal(t.match(/<b>/gu).length, 1, 'רק הכותרת מודגשת');
});

test('רשימה ארוכה נחתכת ל-10 שורות עם "ועוד"', () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ OrderId: `ORD-9${i}`, CustomerId: 'CUST-0001', Total: 100, Status: 'New', OrderDate: '@today' })).map(asAirtable('M'));
  const t = reply('orders', { tables: { 'הזמנות': many } });
  assert.equal(t.split('\n').length, 12);
  assert.match(t, /ועוד 4…$/);
});

test('פקודה לא מוכרת בהקשר ← today. הקשר שאינו של הבעלים ← שום דוח', () => {
  assert.equal(report('drop_tables')[0].json.command, 'today');
  assert.deepEqual(report('revenue', { ctx: { mode: 'stranger' } }), []);
  assert.deepEqual(report('revenue', { ctx: { mode: 'setup' } }), []);
});
