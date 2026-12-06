/* Shon Electronics · מסמך מס להצגה ולהדפסה (הדמיה).
   הכתובת: #/<מספר הזמנה>/<מספר מסמך>, למשל #/SE-10245/40101. אין בה פרטים אישיים, רק מזהים.
   מי רואה: צוות מחובר (מערכת הצוות), או הלקוח שההזמנה שלו (האזור האישי). אחרת "אין הרשאה".
   המחירים בחנות כוללים מע"מ. כאן מפרקים את הסכום: לפני מע"מ, מע"מ 18%, וסה"כ.
   זה מסמך הדגמה לפרויקט לימודי, ולא מסמך מס: אין מספר הקצאה אמיתי, ופרטי העסק בדויים (config/brand.json). */
(function () {
  'use strict';

  const UI = window.SEUI;
  const SD = window.StoreDb;
  const el = UI.el;
  const host = document.getElementById('doc');

  // פרטי העסק: הערכים מ-config/brand.json (D-14). כולם בדויים: מספר עוסק לדוגמה, דומיין .example שמור
  const BRAND = {
    name: 'Shon Electronics',
    tagline: 'חנות אלקטרוניקה · עסק בדוי לפרויקט לימודי',
    businessNumber: '000000000',
    address: 'כתובת לדוגמה, ישראל',
    email: 'hello@shon-electronics.example',
    phone: '03-000-0000',
  };
  const VAT_RATE = 0.18;
  const round2 = (n) => Math.round(n * 100) / 100;
  const money = (n) => UI.money2(n);
  const ltr = (t) => el('bdi', { class: 'num', dir: 'ltr' }, String(t));
  // סכומים: הפורמט העברי של הדפדפן כבר מסדר את סימן ה-₪ ואת המינוס, ולכן בלי כיוון כפוי
  const mon = (n) => el('span', { class: 'num' }, money(n));

  function message(title, text, back) {
    UI.clear(host).append(el('section', { class: 'notice' },
      el('h1', { tabindex: '-1' }, title),
      el('p', {}, text),
      back ? el('p', {}, back) : null));
    document.title = `${title} · Shon Electronics`;
    host.querySelector('h1').focus();
  }

  let db;
  try {
    db = SD.createStoreDb();
  } catch (error) {
    message('המסמך לא נטען', 'נסו לרענן את העמוד.');
    return;
  }

  function render() {
    const m = /^#\/([A-Z]{2}-\d{3,8})\/(\d{3,10})$/u.exec(location.hash || '');
    if (!m) { message('לא נבחר מסמך', 'פותחים מסמך מתוך ההזמנה: במערכת הצוות, או באזור האישי של הלקוח.'); return; }
    const [, orderId, docNo] = m;
    const staff = db.session.staff();
    const me = db.session.customer();
    const order = db.order(orderId);
    const doc = order ? (order.documents || []).find((d) => d.number === docNo) : null;
    const backHref = staff ? `../crm/#/orders/${encodeURIComponent(orderId)}` : `../store/#/account/orders/${encodeURIComponent(orderId)}`;
    const back = el('a', { href: backHref }, staff ? 'חזרה להזמנה במערכת הצוות' : 'חזרה להזמנה באזור האישי');
    // בודקים הרשאה לפני שבודקים אם המסמך קיים, כדי לא לגלות לזרים אילו מספרים קיימים
    if (!staff && !(me && order && me.id === order.customerId)) {
      message('אין הרשאה לצפות במסמך', 'המסמך פתוח לצוות החנות ולבעל ההזמנה. נכנסים למערכת הצוות, או לאזור האישי בחנות, ופותחים אותו משם.',
        el('a', { href: '../store/#/account' }, 'לאזור האישי בחנות'));
      return;
    }
    if (!order || !doc) { message('המסמך לא נמצא', `אין מסמך ${docNo} בהזמנה ${orderId}.`, back); return; }

    const customer = db.customer(order.customerId) || {};
    const credit = doc.type === 'חשבונית זיכוי';
    const receipt = doc.type === 'חשבונית מס-קבלה';
    const b2b = customer.type === 'B2B';
    const ship = (db.shippingMethods().find((s) => s.id === (order.delivery || {}).method) || {});
    const payMethod = (db.paymentMethods().find((p) => p.id === order.payment.method) || {}).name || order.payment.method;
    const installments = order.payment.method === 'card' ? Number(order.payment.installments) || 1 : 1;
    const sign = credit ? -1 : 1;

    // שורות המסמך: הפריטים מההזמנה, ודמי משלוח כשורה נפרדת כשיש
    const rows = order.lines.map((l) => ({ name: l.name, sku: l.sku, qty: l.qty, unit: l.price, sum: l.price * l.qty }));
    if (order.shipping > 0) rows.push({ name: `משלוח: ${ship.name || 'משלוח'}`, sku: '', qty: 1, unit: order.shipping, sum: order.shipping });
    const total = Math.abs(Number(doc.amount) || 0);
    const before = round2(total / (1 + VAT_RATE));
    const vat = round2(total - before);

    const deliveryAddress = [(order.delivery || {}).street, (order.delivery || {}).city || customer.city].filter(Boolean).join(', ');
    const kv = (k, v) => el('div', { class: 'kv' }, el('dt', {}, k), el('dd', {}, v || '—'));

    const sheet = el('article', { class: 'sheet', 'aria-labelledby': 'doc-title' },
      el('div', { class: 'watermark', 'aria-hidden': 'true' }, 'מסמך הדגמה'),
      el('header', { class: 'top' },
        el('div', { class: 'brand' },
          el('img', { src: '../assets/logo-mark.svg', alt: '', class: 'brand-mark', width: 44, height: 44 }),
          el('div', {},
            el('p', { class: 'brand-name' }, el('bdi', {}, BRAND.name)),
            el('p', { class: 'brand-meta' }, BRAND.tagline),
            el('p', { class: 'brand-meta' }, 'עוסק מורשה ', ltr(BRAND.businessNumber), ' (מספר לדוגמה) · ', BRAND.address),
            el('p', { class: 'brand-meta' }, ltr(BRAND.email), ' · ', ltr(BRAND.phone)))),
        el('div', { class: 'doc-box' },
          el('h1', { id: 'doc-title', class: 'doc-title', tabindex: '-1' }, doc.type),
          el('p', { class: 'doc-number' }, 'מס׳ ', ltr(doc.number)),
          el('p', { class: 'copy-label' }, 'מקור · הדמיה'))),
      el('div', { class: 'bar', 'aria-hidden': 'true' }),
      el('div', { class: 'cols' },
        el('section', { class: 'card', 'aria-labelledby': 'to-title' },
          el('h2', { id: 'to-title' }, 'לכבוד'),
          el('dl', {},
            kv('שם', customer.name),
            b2b ? kv('חברה', customer.company) : null,
            kv('כתובת', deliveryAddress),
            kv('דוא״ל', customer.email ? ltr(customer.email) : ''),
            kv('טלפון', customer.phone ? ltr(customer.phone) : ''))),
        el('section', { class: 'card', 'aria-labelledby': 'meta-title' },
          el('h2', { id: 'meta-title' }, 'פרטי המסמך'),
          el('dl', {},
            kv('תאריך הפקה', ltr(UI.date(doc.issuedAt))),
            kv('מספר הזמנה', ltr(order.id)),
            kv('מספר לקוח', ltr(customer.id || order.customerId)),
            b2b && !credit ? kv('מספר הקצאה', 'לא הונפק (הדמיה)') : null,
            credit ? kv('מתייחס להזמנה', ltr(order.id)) : null))),
      el('table', { class: 'lines' },
        el('caption', { class: 'sr-only' }, 'פירוט השורות במסמך'),
        el('thead', {}, el('tr', {},
          el('th', { scope: 'col', class: 'n' }, '#'),
          el('th', { scope: 'col' }, 'תיאור'),
          el('th', { scope: 'col', class: 'amt' }, 'כמות'),
          el('th', { scope: 'col', class: 'amt' }, 'מחיר ליחידה'),
          el('th', { scope: 'col', class: 'amt' }, 'סה״כ'))),
        el('tbody', {}, rows.map((r, i) => el('tr', {},
          el('td', { class: 'n' }, ltr(i + 1)),
          el('td', {}, el('span', { class: 'item' }, r.name), r.sku ? el('span', { class: 'sku' }, 'מק״ט ', ltr(r.sku)) : null),
          el('td', { class: 'amt' }, ltr(r.qty)),
          el('td', { class: 'amt' }, mon(sign * r.unit)),
          el('td', { class: 'amt' }, mon(sign * r.sum)))))),
      el('div', { class: 'under' },
        el('p', { class: 'note' }, 'המחירים כוללים מע״מ. ', credit ? 'זיכוי על ההזמנה כולה.' : ''),
        el('dl', { class: 'totals' },
          el('div', { class: 'kv' }, el('dt', {}, 'סכום לפני מע״מ'), el('dd', {}, mon(sign * before))),
          el('div', { class: 'kv' }, el('dt', {}, 'מע״מ ', ltr('18%')), el('dd', {}, mon(sign * vat))),
          el('div', { class: 'kv grand' }, el('dt', {}, credit ? 'סה״כ זיכוי' : 'סה״כ לתשלום'), el('dd', {}, mon(sign * total))))),
      receipt || (!credit && order.payment.status === 'paid')
        ? el('section', { class: 'paid', 'aria-labelledby': 'paid-title' },
          el('h2', { id: 'paid-title' }, receipt ? 'פרטי התקבול' : 'מצב תשלום'),
          el('table', { class: 'lines compact' },
            el('caption', { class: 'sr-only' }, 'התשלום שהתקבל'),
            el('thead', {}, el('tr', {},
              el('th', { scope: 'col' }, 'אמצעי תשלום'),
              el('th', { scope: 'col' }, 'תאריך'),
              el('th', { scope: 'col' }, 'אסמכתה'),
              el('th', { scope: 'col', class: 'amt' }, 'סכום'))),
            el('tbody', {}, el('tr', {},
              el('td', {}, payMethod, installments > 1 ? ` · ${installments} תשלומים ללא ריבית` : ''),
              el('td', {}, order.payment.paidAt ? ltr(UI.date(order.payment.paidAt)) : '—'),
              el('td', {}, order.payment.ref || order.payment.txId ? ltr(order.payment.ref || order.payment.txId) : '—'),
              el('td', { class: 'amt' }, mon(total))))))
        : null,
      el('footer', { class: 'foot' },
        el('span', {}, 'הופק במערכת AI-ERP · מסמך הדגמה לפרויקט לימודי, אינו מסמך מס'),
        el('span', {}, ltr(`${order.id} · ${doc.number}`))));

    const bar = el('nav', { class: 'toolbar', 'aria-label': 'פעולות על המסמך' },
      back,
      el('button', { type: 'button', class: 'print-btn', on: { click: () => window.print() } }, 'הדפסה או שמירה כ-PDF'),
      el('p', { class: 'toolbar-note' }, 'במערכת האמיתית n8n מפיק את אותו מסמך כקובץ PDF ושומר אותו ב-Drive (תהליך "תור הפקה").'));

    UI.clear(host).append(bar, sheet);
    document.title = `${doc.type} ${doc.number} · ${order.id} · Shon Electronics`;
    host.querySelector('#doc-title').focus({ preventScroll: true });
  }

  render();
  window.addEventListener('hashchange', render);
})();
