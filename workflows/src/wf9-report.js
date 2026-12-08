// WF9 · צומת Code "חישוב הדוח" (Run Once for All Items).
// כל המספרים של בוט המנהל מחושבים כאן, מהטבלאות ב-Airtable. המודל לא מחשב ולא כותב אף מספר.
// קלט: הפקודה מ"פקודה לדוח", והשורות משש קריאות Airtable (פורמט Airtable v2.2: { id, createdTime, fields }).
// פלט: פריט אחד עם replyText (HTML של טלגרם: רק <b> ו-<code>, כל טקסט מהטבלאות עובר esc).
// תאריכים לפי שעון ישראל. סכומים: ₪ מעוגל. תאריכים: dd/mm/yyyy (R50).
// Why Code: שמונה דוחות עם קיבוץ, מיון, עיגול ותאריכים בישראל. בצמתים מוכנים זה היה עשרות צמתים, בלי בדיקה מקומית.
// הבדיקות המקומיות: tests/wf9-report.test.js
const ZONE = 'Asia/Jerusalem';
const ctx = $('פקודה לדוח').first().json;
const text = (v) => (v === null || v === undefined ? '' : String(v));

// הגנה כפולה: דוח נבנה רק לבעלים (או לדוח היומי שלו)
if (ctx.mode !== 'owner') return [];

const today = DateTime.now().setZone(ZONE).toISODate();
const month = today.slice(0, 7);

const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const sum = (list) => list.reduce((s, r) => s + num(r.Total), 0);
const ils = (n) => Math.round(num(n)).toLocaleString('en-US') + ' ₪';
const esc = (v) => text(v).replace(/[&<>]/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const clip = (v, n) => { const s = text(v).replace(/\s+/gu, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const day = (v) => text(v).slice(0, 10);
const ddmm = (v) => (/^\d{4}-\d{2}-\d{2}/u.test(text(v)) ? `${text(v).slice(8, 10)}/${text(v).slice(5, 7)}/${text(v).slice(0, 4)}` : '');
function israelDate(ts) {
  const d = new Date(text(ts));
  if (Number.isNaN(d.getTime())) return '';
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const monthName = `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const MAX_LINES = 10;
function list(items, line) {
  const lines = items.slice(0, MAX_LINES).map(line);
  if (items.length > MAX_LINES) lines.push(`ועוד ${items.length - MAX_LINES}…`);
  return lines.join('\n');
}
const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);

// הנתונים. הסינון ב-Airtable רק מצמצם; הכללים עצמם כאן, ולכן נבדקים מקומית
const customers = rows('לקוחות');
const nameById = new Map(customers.map((c) => [text(c.CustomerId), text(c.Name)]));
const customerName = (id) => esc(nameById.get(text(id)) || text(id) || 'לקוח לא ידוע');

const issued = rows('חשבוניות').filter((r) => r.Status === 'Issued');
// הכנסה = חשבונית מס או חשבונית מס/קבלה שהופקה. קבלה משלמת חשבונית שכבר נספרה, ולכן לא נספרת שוב
const sales = issued.filter((r) => r.DocType === 'TaxInvoice' || r.DocType === 'TaxInvoiceReceipt');
const monthSales = sales.filter((r) => day(r.IssueDate).slice(0, 7) === month && day(r.IssueDate) <= today);
const todaySales = monthSales.filter((r) => day(r.IssueDate) === today);
const openInvoices = issued
  .filter((r) => r.DocType === 'TaxInvoice' && r.PaymentStatus === 'Unpaid')
  .sort((a, b) => day(a.IssueDate).localeCompare(day(b.IssueDate)));

const orders = rows('הזמנות');
const waiting = orders.filter((o) => o.Status === 'New' || o.Status === 'Paid')
  .sort((a, b) => day(a.OrderDate).localeCompare(day(b.OrderDate)));
const ordersToday = orders.filter((o) => day(o.OrderDate) === today && o.Status !== 'Cancelled');

const leads = rows('לידים');
const tasks = rows('משימות').filter((t) => t.Status !== 'Done')
  .sort((a, b) => (day(a.DueDate) || '9999').localeCompare(day(b.DueDate) || '9999') || prio(a) - prio(b));
function prio(t) { return { High: 0, Normal: 1, Low: 2 }[t.Priority] ?? 1; }
const overdue = tasks.filter((t) => day(t.DueDate) && day(t.DueDate) < today);
const dueToday = tasks.filter((t) => day(t.DueDate) === today);
const errors = rows('שגיאות').filter((e) => e.Status === 'Open')
  .sort((a, b) => text(b.Created || b.createdTime).localeCompare(text(a.Created || a.createdTime)));

const GOOD = ' 👍';
const reports = {
  today() {
    return [
      `<b>📊 סיכום היום · ${ddmm(today)}</b>`,
      `💰 הכנסות היום: ${ils(sum(todaySales))} · מתחילת החודש: ${ils(sum(monthSales))}`,
      `📦 הזמנות היום: ${ordersToday.length} · ממתינות למשלוח: ${waiting.length}`,
      `🧾 חשבוניות מס פתוחות: ${openInvoices.length} · ${ils(sum(openInvoices))}`,
      `🎯 לידים חדשים: ${leads.filter((l) => l.Status === 'New').length}`,
      `✅ משימות פתוחות: ${tasks.length} · להיום: ${dueToday.length} · באיחור: ${overdue.length}`,
      `🚨 שגיאות פתוחות: ${errors.length}`,
    ].join('\n');
  },
  revenue() {
    const head = `<b>💰 הכנסות ${monthName}</b>`;
    if (!monthSales.length) return `${head}\nעוד אין הכנסות החודש: לא הופקה חשבונית מס מאז ${ddmm(month + '-01')}.`;
    return [
      `${head} · ${ddmm(month + '-01')}–${ddmm(today)}`,
      `סה״כ: ${ils(sum(monthSales))} · ${plural(monthSales.length, 'מסמך אחד', 'מסמכים')}`,
      `מתוכם היום: ${ils(sum(todaySales))}`,
      'חשבוניות מס וחשבוניות מס/קבלה שהופקו, כולל מע״מ. קבלות לא נספרות, כי הן משלמות חשבונית שכבר נספרה.',
    ].join('\n');
  },
  open() {
    if (!openInvoices.length) return '<b>🧾 חשבוניות מס פתוחות</b>\nאין. כל חשבוניות המס שהופקו שולמו.' + GOOD;
    return `<b>🧾 חשבוניות מס פתוחות: ${openInvoices.length} · ${ils(sum(openInvoices))}</b>\n`
      + list(openInvoices, (r) => `• מס' ${esc(r.InvoiceNumber || r.InvoiceId || r.id)} · ${customerName(r.CustomerId)} · ${ils(r.Total)} · ${ddmm(r.IssueDate)}`);
  },
  debts() {
    if (!openInvoices.length) return '<b>👥 חובות לפי לקוח</b>\nאין חובות פתוחים.' + GOOD;
    const by = new Map();
    for (const r of openInvoices) {
      const k = text(r.CustomerId);
      const g = by.get(k) || { id: k, total: 0, count: 0, oldest: day(r.IssueDate) };
      g.total += num(r.Total); g.count += 1;
      if (day(r.IssueDate) && (!g.oldest || day(r.IssueDate) < g.oldest)) g.oldest = day(r.IssueDate);
      by.set(k, g);
    }
    const groups = [...by.values()].sort((a, b) => b.total - a.total);
    return `<b>👥 חובות לפי לקוח: ${plural(groups.length, 'לקוח אחד', 'לקוחות')} · ${ils(sum(openInvoices))}</b>\n`
      + list(groups, (g) => `• ${customerName(g.id)} · ${ils(g.total)} · ${plural(g.count, 'חשבונית אחת', 'חשבוניות')}${g.oldest ? ' · הישנה מ-' + ddmm(g.oldest) : ''}`);
  },
  leads() {
    if (!leads.length) return '<b>🎯 לידים לפי סטטוס</b>\nאין לידים בטבלה.';
    const LABEL = { New: 'חדשים', Contacted: 'פנינו אליהם', Replied: 'ענו לנו', Won: 'נסגרו (לקוחות)', Lost: 'לא רלוונטיים', Duplicate: 'כפולים' };
    const count = new Map();
    for (const l of leads) { const s = text(l.Status) || 'בלי סטטוס'; count.set(s, (count.get(s) || 0) + 1); }
    const order = [...Object.keys(LABEL), ...[...count.keys()].filter((s) => !LABEL[s]).sort()];
    const lines = order.filter((s) => count.get(s)).map((s) => `${LABEL[s] || esc(s)}: ${count.get(s)}`);
    return `<b>🎯 לידים לפי סטטוס: ${leads.length}</b>\n` + lines.join('\n');
  },
  tasks() {
    if (!tasks.length) return '<b>✅ משימות פתוחות</b>\nאין משימות פתוחות.' + GOOD;
    const P = { High: ' · דחוף', Low: ' · נמוך' };
    return `<b>✅ משימות פתוחות: ${tasks.length}</b> · להיום: ${dueToday.length} · באיחור: ${overdue.length}\n`
      + list(tasks, (t) => `• ${day(t.DueDate) && day(t.DueDate) < today ? '⏰ ' : ''}${ddmm(t.DueDate) || 'בלי תאריך'} · ${esc(clip(t.Title, 70))}${P[t.Priority] || ''}${t.Status === 'InProgress' ? ' · בטיפול' : ''}`);
  },
  errors() {
    if (!errors.length) return '<b>🚨 שגיאות פתוחות</b>\nאין שגיאות פתוחות.' + GOOD;
    const wf = (v) => { const m = text(v).match(/\bWF[\w-]*/u); return m ? m[0] : clip(v, 30); };
    return `<b>🚨 שגיאות פתוחות: ${errors.length}</b>\n`
      + list(errors, (e) => `• ${ddmm(israelDate(e.Created || e.createdTime))} · ${esc(wf(e.Workflow))} · ${esc(clip(e.Summary || e.Message, 80))}${e.Severity === 'High' ? ' · חמורה' : ''}`);
  },
  orders() {
    if (!waiting.length) return '<b>📦 הזמנות שעוד לא נשלחו</b>\nאין. כל ההזמנות נשלחו או נסגרו.' + GOOD;
    const S = { New: 'ממתינה לתשלום', Paid: 'שולמה, לשלוח' };
    return `<b>📦 הזמנות שעוד לא נשלחו: ${waiting.length} · ${ils(sum(waiting))}</b>\n`
      + list(waiting, (o) => `• ${esc(o.OrderId || o.id)} · ${customerName(o.CustomerId)} · ${ils(o.Total)} · ${S[o.Status]} · ${ddmm(o.OrderDate)}`);
  },
};

const command = reports[ctx.command] ? ctx.command : 'today';
let replyText = reports[command]();
if (replyText.length > 3800) replyText = replyText.slice(0, 3790) + '\n…';
return [{ json: { chatId: ctx.chatId, command, source: ctx.source, replyText } }];
