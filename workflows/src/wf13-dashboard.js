// WF13 · dashboard (R42): מספרים ללוח הבקרה של הצוות.
// הקוד הזה רץ בצומת Code "חישוב לוח הבקרה" ב-WF13 (מצב Run Once for All Items).
// Why Code: חמישה סיכומים מארבע טבלאות (הכנסה החודש, מסמכים פתוחים, לידים לפי מצב, משימות להיום,
// הזמנות לפי מצב). בצמתי Summarize זה היה 5 צמתים ומיזוג. הבדיקות: tests/wf13-staff.test.js.

const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);
const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const month = today.slice(0, 7);
const countBy = (list, field) => list.reduce((acc, r) => { const k = text(r[field]) || 'ללא'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});

const invoices = rows('מסמכים');
const leads = rows('לידים');
const tasks = rows('משימות');
const orders = rows('הזמנות לצוות');

const issuedMonth = invoices.filter((i) => text(i.Status) === 'Issued' && text(i.IssueDate).slice(0, 7) === month && text(i.DocType) !== 'Receipt');
const unpaid = invoices.filter((i) => text(i.Status) === 'Issued' && text(i.PaymentStatus) === 'Unpaid');
const inProgress = invoices.filter((i) => ['Draft', 'Queued', 'Processing'].includes(text(i.Status)));
const rejected = invoices.filter((i) => text(i.Status) === 'Rejected');
// פניות שירות (Type=Service, D-19) שעוד לא טופלו. משימה בלי Type נחשבת Sales
const serviceOpen = tasks.filter((t) => text(t.Type) === 'Service' && text(t.Status) !== 'Done');
const openToday = tasks
  .filter((t) => text(t.Status) !== 'Done' && text(t.DueDate) && text(t.DueDate) <= today)
  .sort((a, b) => text(a.DueDate).localeCompare(text(b.DueDate)));

return [{
  json: {
    httpStatus: 200,
    response: {
      ok: true,
      asOf: today,
      revenueMonth: { month, total: round2(issuedMonth.reduce((s, i) => s + (Number(i.Total) || 0), 0)), documents: issuedMonth.length },
      invoices: {
        unpaid: { count: unpaid.length, total: round2(unpaid.reduce((s, i) => s + (Number(i.Total) || 0), 0)) },
        inProgress: inProgress.length,
        rejected: rejected.length,
      },
      leadsByStatus: countBy(leads, 'Status'),
      tasksToday: {
        count: openToday.length,
        items: openToday.slice(0, 10).map((t) => ({ id: t.id, title: text(t.Title), type: text(t.Type) || 'Sales', due: text(t.DueDate), priority: text(t.Priority), status: text(t.Status) })),
      },
      serviceOpen: serviceOpen.length,
      ordersByStatus: countBy(orders, 'Status'),
    },
  },
}];
