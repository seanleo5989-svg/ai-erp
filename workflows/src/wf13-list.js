// WF13 · list: רשימה מטבלה אחת, רק עם השדות שמותר להראות.
// הקוד הזה רץ בצומת Code "סינון השדות" ב-WF13 (מצב Run Once for All Items).
// Why Code: רשימת שדות מותרת לכל טבלה (allowlist), סינון לפי Type ב-Tasks, מיון לפי זמן יצירה וחיתוך ל-limit.
// ב-Tasks משימה בלי Type נחשבת Sales (D-19), ולכן היא גם מוצגת כך.
// שדות פנימיים לא יוצאים: Orders.Notes (סימוני תשלום), מזהי Gmail, קישורי הרצה ב-ErrorLog.
// הבדיקות: tests/wf13-staff.test.js.

const FIELDS = {
  Orders: ['OrderId', 'StoreOrderId', 'CustomerId', 'Lines', 'Total', 'Status', 'OrderDate', 'InvoiceId'],
  Invoices: ['InvoiceId', 'InvoiceNumber', 'DocType', 'CustomerId', 'OrderId', 'Total', 'Status', 'PaymentStatus', 'IssueDate', 'PdfUrl', 'ErrorReason'],
  Leads: ['Name', 'Email', 'Company', 'Phone', 'Status', 'Source', 'Interest', 'CustomerId'],
  Tasks: ['Title', 'Type', 'Channel', 'Status', 'DueDate', 'Priority', 'RelatedId', 'Notes'],
  Customers: ['CustomerId', 'Name', 'Email', 'Phone', 'Company', 'Type', 'City'],
  Products: ['ProductId', 'Name', 'Category', 'Price', 'InStock'],
  ErrorLog: ['Summary', 'Workflow', 'Node', 'Message', 'Severity', 'Status', 'RecordRef'],
};
const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const req = $('בדיקת בקשת צוות').first().json.payload;
const allowed = FIELDS[req.table] || [];
const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();
let all = $input.all().map((i) => flat(i.json)).filter((r) => r && r.id);
if (req.table === 'Tasks') all = all.map((r) => ({ ...r, Type: text(r.Type) || 'Sales' }));
if (req.type) all = all.filter((r) => r.Type === req.type);
all.sort((a, b) => String(b.createdTime || '').localeCompare(String(a.createdTime || '')));
const pick = (r) => {
  const out = { id: r.id, createdTime: r.createdTime || '' };
  for (const f of allowed) {
    if (r[f] === undefined || r[f] === null) continue;
    out[f] = typeof r[f] === 'string' && r[f].length > 600 ? r[f].slice(0, 600) + '…' : r[f];
  }
  return out;
};
return [{ json: { httpStatus: 200, response: { ok: true, table: req.table, type: req.type || '', total: all.length, count: Math.min(all.length, req.limit), fields: allowed, rows: all.slice(0, req.limit).map(pick) } } }];
