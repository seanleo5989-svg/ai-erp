/* דף התשלום של ספק הסליקה, בסביבת הבדיקה (provider-sim).
   זה הדף של "הספק", לא של החנות: הוא פותח קוד חד-פעמי חתום עם תוקף, מציג את מה שהספק קיבל מהחנות
   (הזמנה, סכום, אמצעי, תשלומים), ונותן לבודק לבחור תוצאה. אין כאן שדות כרטיס ואין שמירה של פרטי כרטיס.
   אחרי הבחירה הספק שולח לחנות הודעת שרת חתומה. בסביבה המקומית "השרת של החנות" הוא אותו קוד אימות
   (PayAdapter.verifyNotification) שרץ כאן בדפדפן. בהעלאה לאוויר הספק שולח POST לפונקציית שרת, והעדכון עובר דרך WF13.
   בניית DOM בלבד, בלי innerHTML. */
(function () {
  'use strict';

  const main = document.getElementById('main');
  const RETURN_OK = /^store\/index\.html#\/thanks\/[A-Za-z0-9-]{3,40}$/u;
  const METHOD = { card: 'כרטיס אשראי', bit: 'Bit', wallet: 'Apple Pay / Google Pay' };
  const STATUS = { pending: 'ממתין', success: 'התשלום הצליח', declined: 'התשלום נדחה', cancelled: 'הלקוח ביטל', expired: 'פג תוקף' };
  const SERVER = {
    paid: 'החנות סימנה את ההזמנה כשולמה והפיקה חשבונית',
    duplicate: 'כפילות: ההודעה כבר טופלה, ולא שונה דבר',
    declined: 'נרשם תשלום שנדחה. ההזמנה ממתינה לתשלום',
    cancelled: 'נרשם תשלום שבוטל. ההזמנה ממתינה לתשלום',
    bad_signature: 'נדחתה: החתימה לא תקינה. ההזמנה לא שונתה',
    bad_schema: 'נדחתה: מבנה ההודעה לא תקין',
    stale: 'נדחתה: ההודעה ישנה מדי',
    amount_mismatch: 'נדחתה: הסכום לא תואם להזמנה. נפתחה משימה לבדיקה',
    double_payment: 'נדחתה: ההזמנה כבר שולמה. נפתחה משימה להחזר',
    order_not_payable: 'נדחתה: ההזמנה לא במצב לתשלום. נפתחה משימה להחזר',
    order_not_found: 'נדחתה: ההזמנה לא נמצאה',
    unknown_payment: 'נדחתה: מזהה העסקה לא מוכר לחנות',
  };
  const money = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const clock = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' });

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'on') Object.entries(v).forEach(([ev, fn]) => node.addEventListener(ev, fn));
      else if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, String(v));
    });
    kids.flat().forEach((kid) => { if (kid !== null && kid !== undefined && kid !== false) node.append(kid instanceof Node ? kid : document.createTextNode(String(kid))); });
    return node;
  }
  function ltr(text, cls) { return el('span', { class: `ltr${cls ? ` ${cls}` : ''}`, dir: 'ltr' }, text); }
  function show(title, ...nodes) {
    document.title = `${title} · מצב בדיקה`;
    main.replaceChildren(...nodes.flat().filter(Boolean));
    const h = main.querySelector('h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: false }); }
  }
  function backHref(session) {
    return session && RETURN_OK.test(session.returnUrl || '') ? `../${session.returnUrl}` : '../store/index.html#/account';
  }
  function backLink(session, primary) {
    return el('a', { class: `pp-btn${primary ? ' pp-btn-ok' : ''}`, href: backHref(session) }, `חזרה ל-${(session && session.merchant) || 'Shon Electronics'}`);
  }
  /* חלוקה לתשלומים באגורות: כל התשלומים שווים, והראשון סופג את השארית, כמו אצל רוב הספקים */
  function split(amount, n) {
    const total = Math.round(Number(amount) * 100);
    const base = Math.floor(total / n);
    return { first: (total - base * (n - 1)) / 100, rest: base / 100 };
  }

  let provider;
  let merchant;
  try {
    const keys = window.PaySimProvider.loadSimKeys(window.localStorage);
    provider = window.PaySimProvider.createSimProvider({ storage: window.localStorage, keys });
    // "השרת של החנות" בסביבה המקומית: אותו מתאם, אותו מפתח הודעות. בשרת אמיתי המפתח במשתני סביבה
    merchant = window.PayAdapter.createPaymentAdapter({ db: window.StoreDb.createStoreDb(), provider, webhookSecret: keys.webhookSecret });
  } catch (error) {
    show('דף התשלום לא נטען',
      el('section', { class: 'pp-card' },
        el('h1', {}, 'דף התשלום לא נטען'),
        el('p', {}, 'הדפדפן הזה לא מאפשר את הבדיקה (צריך אחסון מקומי והצפנה של הדפדפן). אפשר לנסות בדפדפן מעודכן, בכתובת localhost.'),
        el('div', { class: 'pp-actions' }, backLink(null, true))));
    return;
  }

  const token = new URLSearchParams(location.hash.slice(1)).get('t') || '';

  function renderError(r) {
    const s = r.session || null;
    const map = {
      missing: ['חסר קוד תשלום', 'לדף הזה מגיעים מהקופה של החנות. חוזרים לחנות ופותחים את התשלום מההזמנה.'],
      expired: ['פג תוקף דף התשלום', 'דף תשלום תקף 30 דקות. חוזרים לחנות ופותחים דף חדש מההזמנה. לא בוצע חיוב.'],
      used: ['כבר השתמשו בדף התשלום הזה', `קוד התשלום הוא חד-פעמי. התוצאה שנרשמה: ${s ? STATUS[s.status] || s.status : 'לא ידועה'}.`],
    };
    const [title, text] = map[r.error] || ['קוד התשלום לא תקין', 'הקישור לדף התשלום פגום או לא שייך לעסקה. חוזרים לחנות ופותחים את התשלום מההזמנה.'];
    show(title, el('section', { class: 'pp-card' }, el('h1', {}, title), el('p', {}, text), el('div', { class: 'pp-actions' }, backLink(s, true))));
  }

  function renderSession(s) {
    const n = s.method === 'card' ? s.installments || 1 : 1;
    const parts = n > 1 ? split(s.amount, n) : null;
    const kv = el('dl', { class: 'pp-kv' },
      el('div', {}, el('dt', {}, 'בית העסק'), el('dd', {}, ltr(s.merchant))),
      el('div', {}, el('dt', {}, 'מספר הזמנה'), el('dd', {}, ltr(s.orderId, 'mono'))),
      el('div', {}, el('dt', {}, 'סכום לתשלום'), el('dd', { class: 'pp-amount num' }, money.format(s.amount))),
      el('div', {}, el('dt', {}, 'אמצעי תשלום'), el('dd', {}, METHOD[s.method] || s.method)),
      s.method === 'card' ? el('div', {}, el('dt', {}, 'תשלומים'), el('dd', { class: 'num' },
        parts ? `${n} תשלומים: הראשון ${money.format(parts.first)}, ועוד ${n - 1} של ${money.format(parts.rest)}` : 'תשלום אחד')) : null,
      el('div', {}, el('dt', {}, 'הדף בתוקף עד'), el('dd', { class: 'num' }, clock.format(new Date(s.expiresAt)))),
      el('div', {}, el('dt', {}, 'מזהה עסקה אצל הספק'), el('dd', {}, ltr(s.providerRef, 'mono'))));
    const what = {
      card: 'כאן הלקוח היה מקליד את פרטי הכרטיס בעמוד של הספק. בסביבת הבדיקה אין שדות כרטיס, ובוחרים תוצאה.',
      bit: 'כאן הלקוח היה מאשר את התשלום באפליקציית Bit. בסביבת הבדיקה בוחרים תוצאה.',
      wallet: 'כאן הלקוח היה מאשר ב-Apple Pay או ב-Google Pay. בסביבת הבדיקה בוחרים תוצאה.',
    }[s.method];

    const modes = [
      ['once', 'לשלוח פעם אחת (רגיל)'],
      ['none', 'לא לשלוח, כאילו ההודעה אבדה בדרך'],
      ['twice', 'לשלוח פעמיים, כדי לבדוק הגנה מכפילות'],
      ['badsig', 'לשלוח עם חתימה שגויה'],
    ];
    const tester = el('details', { class: 'pp-tester' },
      el('summary', {}, 'אפשרויות בדיקה (סביבת הדגמה)'),
      el('fieldset', {},
        el('legend', {}, 'מה קורה עם הודעת השרת לחנות אחרי שבוחרים תוצאה?'),
        modes.map(([v, label], i) => el('label', { class: 'pp-opt', for: `mode-${v}` },
          el('input', { type: 'radio', name: 'mode', id: `mode-${v}`, value: v, checked: i === 0 }), el('span', {}, label)))));

    const buttons = [
      el('button', { type: 'button', class: 'pp-btn pp-btn-ok', 'data-outcome': 'success' }, 'התשלום הצליח'),
      el('button', { type: 'button', class: 'pp-btn pp-btn-bad', 'data-outcome': 'declined' }, s.method === 'card' ? 'הכרטיס נדחה' : 'התשלום נדחה'),
      el('button', { type: 'button', class: 'pp-btn', 'data-outcome': 'cancelled' }, 'הלקוח ביטל'),
    ];
    const group = el('div', { class: 'pp-outcomes', role: 'group', 'aria-labelledby': 'pp-choose' }, buttons);
    let busy = false;
    buttons.forEach((b) => b.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      buttons.forEach((x) => { x.disabled = true; });
      b.setAttribute('aria-busy', 'true');
      const picked = main.querySelector('input[name="mode"]:checked');
      await finish(b.getAttribute('data-outcome'), picked ? picked.value : 'once');
    }));

    show(`תשלום ל-${s.merchant}`,
      el('section', { class: 'pp-card', 'aria-labelledby': 'pp-title' },
        el('h1', { id: 'pp-title' }, 'תשלום ל-', ltr(s.merchant)),
        el('p', { class: 'pp-sub' }, 'הסכום נקבע אצל בית העסק לפי ההזמנה השמורה, ולא ניתן לשנות אותו בדף הזה.'),
        kv),
      el('section', { class: 'pp-card', 'aria-labelledby': 'pp-choose' },
        el('h2', { id: 'pp-choose' }, 'מה קרה בתשלום?'),
        what ? el('p', { class: 'pp-note' }, what) : null,
        group,
        tester));
  }

  async function finish(outcome, mode) {
    const done = await provider.complete(token, outcome);
    if (!done.ok) { renderError(done); return; }
    const s = done.session;
    const n = done.notification;
    const log = [];
    const deliver = async (req, label) => {
      const r = await merchant.verifyNotification(req);
      log.push({ label, http: r.http, code: r.status === 'rejected' ? r.reason : r.status });
      return r;
    };
    if (mode === 'once') await deliver(n, 'הודעה 1');
    if (mode === 'twice') { await deliver(n, 'הודעה 1'); await deliver(n, 'הודעה 2 (אותה הודעה שוב)'); }
    if (mode === 'badsig') {
      const last = n.signature.slice(-1);
      await deliver({ rawBody: n.rawBody, signature: n.signature.slice(0, -1) + (last === '0' ? '1' : '0') }, 'הודעה עם חתימה שגויה');
    }
    renderResult(outcome, mode, s, log);
  }

  function renderResult(outcome, mode, s, log) {
    const sent = log.length > 0;
    const first = log[0];
    let kind = 'warn';
    let title;
    let text;
    if (outcome === 'success') {
      title = 'התשלום הצליח';
      if (!sent) {
        text = 'הספק אישר את התשלום, אבל ההודעה לחנות לא נשלחה (לפי אפשרויות הבדיקה). ההזמנה עדיין ממתינה לתשלום. כך בודקים התאמה: בלוח הבקרה, בפרטי ההזמנה, "בדיקת מצב מול ספק הסליקה".';
      } else if (first.code === 'paid') {
        kind = 'ok';
        text = 'החנות קיבלה את האישור החתום, סימנה את ההזמנה כשולמה והפיקה חשבונית.';
      } else {
        kind = 'bad';
        text = `הספק אישר את התשלום, אבל החנות דחתה את ההודעה: ${SERVER[first.code] || first.code}. אפשר לתקן בבדיקת מצב מול ספק הסליקה בלוח הבקרה.`;
      }
    } else {
      kind = 'bad';
      title = outcome === 'declined' ? (s.method === 'card' ? 'הכרטיס נדחה' : 'התשלום נדחה') : 'הלקוח ביטל את התשלום';
      text = 'לא בוצע חיוב. ההזמנה שמורה וממתינה לתשלום, ואפשר לנסות שוב מהחנות.';
    }
    // הפרטים הטכניים (קוד HTTP, מזהה עסקה) מקופלים: הלקוח רואה רק את התוצאה ואת הכפתור חזרה לחנות
    const logBox = el('details', { class: 'pp-log pp-tester' },
      el('summary', {}, 'פרטים טכניים'),
      el('ol', {},
        el('li', {}, 'תוצאה אצל הספק: ', STATUS[s.status] || s.status, ' · ', ltr(s.providerRef, 'mono')),
        sent ? log.map((x) => el('li', {}, `${x.label}: `, ltr(`HTTP ${x.http}`, 'mono'), ' · ', SERVER[x.code] || x.code))
          : el('li', {}, 'הודעת השרת לחנות: לא נשלחה')));
    show(title,
      el('section', { class: `pp-result pp-result-${kind}`, 'aria-labelledby': 'pp-res-title' },
        el('h1', { id: 'pp-res-title' }, title),
        el('p', {}, text),
        el('div', { class: 'pp-actions' }, backLink(s, true))),
      logBox);
  }

  (async function start() {
    if (!token) { renderError({ error: 'missing' }); return; }
    let opened;
    try { opened = await provider.openSession(token); } catch (error) { opened = { ok: false, error: 'malformed' }; }
    if (!opened.ok) { renderError(opened); return; }
    renderSession(opened.session);
  }());
}());
