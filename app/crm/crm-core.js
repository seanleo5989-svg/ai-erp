/* Shon Electronics · מערכת הצוות: לוגיקה טהורה בלי DOM, כדי שאפשר לבדוק אותה ב-Node (tests/crm-core.test.js).
   - לוח הבקרה: חשבוניות פתוחות ולידים לפי סטטוס, מהשרת כשיש חיבור ותשובה תקינה, אחרת מהנתונים המקומיים.
   - מסמכים וקבלות: סוג ומצב אחידים למסמכים המקומיים ולמסמכים מהשרת, חיפוש וסינון.
   - ליד ידני: בדיקת השדות לפי הכללים של השרת (wf13-public-check.js) ותרגום התשובה להודעה בעברית.
   מספרים מגיעים רק מהנתונים. כשאין נתון תקין מהשרת, חוזרים לנתונים המקומיים ומסמנים "נתוני הדגמה". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrmCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function text(value) { return value === null || value === undefined ? '' : String(value); }
  function isObj(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
  function isCount(value) { return typeof value === 'number' && Number.isInteger(value) && value >= 0; }
  function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

  function leadsCore(core) {
    if (core) return core;
    if (typeof globalThis !== 'undefined' && globalThis.LeadsCore) return globalThis.LeadsCore;
    try { return typeof require === 'function' ? require('../shared/js/leads-core.js') : null; } catch (error) { return null; }
  }

  /* ---------- לוח בקרה ---------- */

  /* חשבוניות פתוחות במצב הדגמה: מסמך בסכום חיובי (לא זיכוי) בהזמנה שהתשלום עליה עוד ממתין.
     זה המקביל המקומי ל"Issued + Unpaid" בשרת (wf13-dashboard.js) */
  function openInvoices(orders) {
    let count = 0;
    let total = 0;
    (Array.isArray(orders) ? orders : []).forEach((o) => {
      if (!isObj(o) || !isObj(o.payment) || o.payment.status !== 'pending') return;
      (Array.isArray(o.documents) ? o.documents : []).forEach((d) => {
        const amount = Number(d && d.amount);
        if (Number.isFinite(amount) && amount > 0) { count += 1; total += amount; }
      });
    });
    return { count, total: round2(total) };
  }

  /* שורות "לידים לפי סטטוס": קודם הסטטוסים המוכרים לפי הסדר (גם 0), ואחריהם ערכים לא מוכרים מהשרת (למשל "ללא") */
  function leadRows(counts, statuses) {
    const obj = isObj(counts) ? counts : {};
    const known = Array.isArray(statuses) ? statuses : [];
    const rows = known.map((s) => ({ status: s, count: isCount(obj[s]) ? obj[s] : 0 }));
    Object.keys(obj).filter((k) => !known.includes(k) && isCount(obj[k]) && obj[k] > 0).forEach((k) => rows.push({ status: k, count: obj[k] }));
    return { rows, total: rows.reduce((n, r) => n + r.count, 0) };
  }

  function serverInvoices(d) {
    if (!isObj(d) || d.ok === false || !isObj(d.invoices) || !isObj(d.invoices.unpaid)) return null;
    const u = d.invoices.unpaid;
    if (!isCount(u.count) || typeof u.total !== 'number' || !Number.isFinite(u.total) || u.total < 0) return null;
    return { count: u.count, total: round2(u.total) };
  }

  function serverLeads(d) {
    if (!isObj(d) || d.ok === false || !isObj(d.leadsByStatus)) return null;
    const vals = Object.values(d.leadsByStatus);
    if (!vals.every(isCount)) return null;
    return d.leadsByStatus;
  }

  /* opts: { connected, server (תשובת dashboard מהשרת או null), local: { orders, leadCounts }, statuses }
     כל כרטיס בוחר מקור בנפרד: שרת רק כשיש חיבור והחלק שלו בתשובה תקין */
  function dashCards(opts) {
    const o = opts || {};
    const local = o.local || {};
    const live = o.connected ? o.server : null;
    const inv = serverInvoices(live);
    const srvLeads = serverLeads(live);
    const localInv = openInvoices(local.orders);
    return {
      invoices: inv ? { source: 'server', ...inv } : { source: 'demo', ...localInv },
      leads: { source: srvLeads ? 'server' : 'demo', ...leadRows(srvLeads || local.leadCounts, o.statuses) },
    };
  }

  /* ---------- מסמכים וקבלות ---------- */

  const DOC_TYPES = [
    { key: 'TaxInvoiceReceipt', label: 'חשבונית מס-קבלה' },
    { key: 'TaxInvoice', label: 'חשבונית מס' },
    { key: 'CreditNote', label: 'חשבונית זיכוי' },
    { key: 'Receipt', label: 'קבלה' },
  ];
  const BASE_TYPES = ['TaxInvoiceReceipt', 'TaxInvoice', 'CreditNote'];
  const DOC_STATUS = {
    paid: { label: 'שולם', kind: 'ok' },
    unpaid: { label: 'לא שולם', kind: 'warn' },
    credited: { label: 'זוכה', kind: 'idle' },
    issued: { label: 'הופק', kind: 'info' },
    processing: { label: 'בהפקה', kind: 'info' },
    failed: { label: 'נדחה או נכשל', kind: 'bad' },
    unknown: { label: 'לא ידוע', kind: 'idle' },
  };
  const STATUS_ORDER = Object.keys(DOC_STATUS);

  function docTypeKey(label) {
    const t = DOC_TYPES.find((x) => x.label === text(label) || x.key === text(label));
    return t ? t.key : text(label);
  }
  function docTypeLabel(key) {
    const t = DOC_TYPES.find((x) => x.key === text(key));
    return t ? t.label : text(key);
  }

  /* מסמך מקומי: המצב לפי התשלום של ההזמנה. זיכוי (הזמנה שבוטלה או הוחזרה אחרי תשלום) = "זוכה", גם למסמך המקורי וגם לחשבונית הזיכוי */
  function localDocStatus(paymentStatus) {
    const p = text(paymentStatus);
    if (p === 'paid') return 'paid';
    if (p === 'refunded') return 'credited';
    if (p === 'pending') return 'unpaid';
    return 'issued';
  }

  /* מסמך מהשרת (טבלת Invoices): קודם מצב ההפקה, ואחרי "הופק" מצב התשלום */
  function serverDocStatus(row) {
    const r = isObj(row) ? row : {};
    const s = text(r.Status);
    if (['Draft', 'Queued', 'Processing'].includes(s)) return 'processing';
    if (['Rejected', 'Error'].includes(s)) return 'failed';
    if (s === 'Issued') {
      if (text(r.PaymentStatus) === 'Paid') return 'paid';
      if (text(r.PaymentStatus) === 'Unpaid') return 'unpaid';
      return 'issued';
    }
    return 'unknown';
  }

  /* documents: מ-db.documents() (כל מסמך עם orderId ו-customerId). paymentOf(orderId) → מצב התשלום של ההזמנה */
  function localDocRows(documents, paymentOf, customerName) {
    return (Array.isArray(documents) ? documents : []).map((d) => ({
      src: d,
      typeKey: docTypeKey(d.type),
      status: localDocStatus(paymentOf ? paymentOf(d.orderId) : ''),
      haystack: [d.number, d.orderId, d.customerId, customerName ? customerName(d.customerId) : ''],
    }));
  }

  function serverDocRows(rows) {
    return (Array.isArray(rows) ? rows : []).filter(isObj).map((r) => ({
      src: r,
      typeKey: text(r.DocType),
      status: serverDocStatus(r),
      haystack: [r.InvoiceNumber, r.InvoiceId, r.OrderId, r.CustomerId],
    }));
  }

  /* חיפוש: בלי רווחים כפולים, בלי ניקוד, בלי הבדל בין אותיות גדולות לקטנות */
  function searchable(value) {
    return text(value).trim().replace(/\s+/gu, ' ').normalize('NFD').replace(/[\u0591-\u05C7]/gu, '').toLocaleLowerCase();
  }

  function filterDocs(rows, filters) {
    const f = filters || {};
    const q = searchable(f.q);
    return (Array.isArray(rows) ? rows : []).filter((r) => (!f.type || r.typeKey === f.type)
      && (!f.status || r.status === f.status)
      && (!q || (r.haystack || []).some((v) => searchable(v).includes(q))));
  }

  /* האפשרויות בסינון: הסוגים הבסיסיים ומה שקיים בפועל, והמצבים שקיימים בפועל. הבחירה הנוכחית תמיד נשארת ברשימה */
  function typeOptions(rows, current) {
    const keys = new Set(BASE_TYPES);
    (rows || []).forEach((r) => { if (r.typeKey) keys.add(r.typeKey); });
    if (current) keys.add(current);
    const order = DOC_TYPES.map((t) => t.key);
    return [...keys].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)).map((k) => ({ value: k, label: docTypeLabel(k) }));
  }
  function statusOptions(rows, current) {
    const keys = new Set((rows || []).map((r) => r.status).filter(Boolean));
    if (current) keys.add(current);
    return STATUS_ORDER.filter((k) => keys.has(k)).map((k) => ({ value: k, label: DOC_STATUS[k].label }));
  }

  /* ---------- ליד ידני לשרת (lead.create) ---------- */

  // אותה בדיקת מייל כמו בשרת (wf13-public-check.js), כדי שהשרת לא ידחה מה שעבר כאן
  const SERVER_EMAIL = /^[^\s@"'\\<>(),;:]+@[^\s@"'\\<>(),;:]+\.[^\s@"'\\<>(),;:]{2,}$/u;

  /* input: { Name, Email, Phone, Company, Interest }. מחזיר { ok, errors, payload }.
     השגיאות לפי שמות השדות של הליד (Name, Email, ...), כמו בשמירה המקומית */
  function leadForServer(input, core) {
    const LC = leadsCore(core);
    if (!LC) return { ok: false, errors: { Name: 'רכיב הבדיקה של הלידים לא נטען. רעננו את העמוד' } };
    const src = isObj(input) ? input : {};
    const lead = LC.normalizeLead({ Name: src.Name, Email: src.Email, Phone: src.Phone, Company: src.Company, Interest: src.Interest, Source: 'App', Status: 'New' });
    const errors = { ...LC.validateLead(lead).errors };
    delete errors.Source;
    delete errors.Status;
    if (!errors.Email && (lead.Email.length > 120 || !SERVER_EMAIL.test(lead.Email))) errors.Email = 'כתובת המייל לא תקינה. כתבו כתובת כמו name@example.com';
    if (!errors.Company && Array.from(lead.Company).length > 80) errors.Company = 'שם החברה ארוך מדי. כתבו עד 80 תווים';
    if (!errors.Phone && lead.Phone.length > 30) errors.Phone = 'מספר הטלפון ארוך מדי';
    const interestLen = Array.from(lead.Interest).length;
    if (!errors.Interest && (interestLen < 2 || interestLen > 300)) errors.Interest = 'כתבו במה הליד מתעניין (2 עד 300 תווים)';
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, errors: {}, payload: { name: lead.Name, email: lead.Email, phone: lead.Phone, company: lead.Company, interest: lead.Interest } };
  }

  function sentence(value) { return text(value).trim().replace(/[.。]+$/u, ''); }

  /* תשובת api.publicCall('lead.create') ← הודעה לצוות. kind: ok | bad | warn */
  function leadServerResult(res) {
    const r = isObj(res) ? res : {};
    if (r.ok === true && r.status === 'new') return { ok: true, status: 'new', kind: 'ok', text: 'הליד נשלח לשרת ונשמר שם כליד חדש.' };
    if (r.ok === true && r.status === 'duplicate') return { ok: true, status: 'duplicate', kind: 'ok', text: 'השרת קיבל את הליד. כבר היה שם ליד עם המייל הזה, ולכן הוא נשמר ככפול ולא נפתח ליד חדש.' };
    // תשובה שלא ברור ממנה אם הליד נשמר (אין תשובה בזמן, תקלת שרת, תשובה בצורה לא צפויה): לא כותבים "נכשל" ולא "נשמר"
    if (r.ok === true || ['timeout', 'server', 'bad_response'].includes(r.status)) {
      return { ok: false, status: r.status || 'unknown', kind: 'warn', text: 'לא ברור אם הליד נשמר בשרת: התשובה לא הגיעה בזמן או לא הייתה בצורה הצפויה. כדאי לבדוק ברשימת הלידים בשרת לפני ששולחים שוב.' };
    }
    const why = sentence(r.message) || 'השרת לא אישר את השמירה';
    return { ok: false, status: r.status || 'error', kind: 'bad', text: `הליד לא נשמר בשרת: ${why}. הפרטים נשארו בטופס, ואפשר לנסות שוב.` };
  }

  return {
    openInvoices, leadRows, serverInvoices, serverLeads, dashCards,
    DOC_TYPES, DOC_STATUS, docTypeKey, docTypeLabel, localDocStatus, serverDocStatus,
    localDocRows, serverDocRows, filterDocs, typeOptions, statusOptions, searchable,
    leadForServer, leadServerResult,
  };
});
