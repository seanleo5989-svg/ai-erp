/* Shon Electronics · מערכת הניהול של הצוות (Back Office).
   מסכים: לוח בקרה, הזמנות, מסמכים וקבלות, לקוחות, לידים, פניות שירות, משימות, מוצרים ומלאי (עם תנועות מלאי), יומן אוטומציות,
   נוספים (חיבור לשרת, תיק תמונות, ייצוא וייבוא נתונים), הגדרות.
   כל הנתונים עוברים דרך StoreDb (משותף לחנות) ו-LeadsStore (משותף לטופס יצירת הקשר בחנות).
   DOM נבנה רק עם createElement/textContent (CSP בלי inline). */
(function () {
  'use strict';

  const UI = window.SEUI;
  const SD = window.StoreDb;
  const LC = window.LeadsCore;
  const CC = window.CrmCore; // לוגיקה טהורה של המסכים (crm-core.js), נבדקת ב-tests/crm-core.test.js
  const h = UI.el;
  const main = document.getElementById('main');

  let db;
  try {
    db = SD.createStoreDb();
    UI.mediaChoice = (sku) => db.mediaChoice(sku);
  } catch (error) {
    main.append(h('div', { class: 'empty' }, h('h1', {}, 'המערכת לא נטענה'), h('p', {}, 'קובץ הנתונים חסר. רענן את העמוד, ואם זה חוזר, בדוק שכל קובצי המערכת במקומם.')));
    document.getElementById('shell').hidden = false;
    return;
  }
  const leadsStore = window.LeadsStore.createLeadsStore();
  const LEADS_KEY = 'aierp-demo-leads-v1';

  /* תשלום: אותו מתאם כמו בחנות. הצוות לא מסמן "שולמה" ידנית בכרטיס, Bit או ארנק:
     יש רק בדיקה ישירה מול הספק (reconcile). העברה בנקאית מאושרת עם אסמכתה */
  let pay = null;
  try {
    if (window.PayAdapter && window.PaySimProvider && window.crypto && window.crypto.subtle) {
      const keys = window.PaySimProvider.loadSimKeys(window.localStorage);
      const provider = window.PaySimProvider.createSimProvider({ storage: window.localStorage, keys });
      pay = window.PayAdapter.createPaymentAdapter({ db, provider, webhookSecret: keys.webhookSecret });
    }
  } catch (error) { pay = null; }

  /* n8n (WF13): הכתובת נשמרת בדפדפן, קוד הצוות רק בלשונית (sessionStorage). בלי שניהם: מצב הדגמה מקומי */
  let api = null;
  try {
    if (window.AierpApi && window.AIERP_API_CONFIG) api = window.AierpApi.createApiClient({ config: window.AIERP_API_CONFIG, storage: window.localStorage, session: window.sessionStorage });
  } catch (error) { api = null; }

  /* ---------- מילונים ---------- */
  const ACCESS = {
    manager: ['dashboard', 'orders', 'documents', 'customers', 'leads', 'tickets', 'tasks', 'products', 'automations', 'more', 'media', 'n8n', 'data', 'settings'],
    sales: ['dashboard', 'orders', 'documents', 'customers', 'leads', 'tickets', 'tasks', 'products', 'more', 'media', 'n8n'],
    ops: ['dashboard', 'orders', 'tickets', 'tasks', 'products', 'more', 'n8n'],
  };
  const DEFAULT_ROUTE = { manager: 'dashboard', sales: 'dashboard', ops: 'orders' };
  // מי רשאי לבצע כל מעבר סטטוס
  const ACTION_ROLES = {
    paid: ['manager', 'sales'],
    cancelled: ['manager', 'sales'],
    packing: ['manager', 'ops'],
    shipped: ['manager', 'ops'],
    delivered: ['manager', 'ops'],
    return_requested: ['manager', 'sales', 'ops'],
    refunded: ['manager'],
  };
  const BY_LABEL = { customer: 'הלקוח', system: 'המערכת', ops: 'מחסן ומשלוחים', sales: 'מכירות ושירות', manager: 'מנהל/ת חנות', staff: 'צוות' };
  const PAY_STATUS = { pending: 'ממתין לתשלום', paid: 'שולם', refunded: 'זוכה', cancelled: 'בוטל' };
  // ניסיון תשלום בודד (רשומה ב-payments)
  const ATTEMPT_KIND = { pending: 'warn', paid: 'ok', failed: 'bad', cancelled: 'idle', expired: 'idle', needs_refund: 'bad', refunded: 'idle' };
  const CONFIRMED_BY = { provider: 'הודעה חתומה מהספק', 'status-check': 'בדיקה ישירה מול הספק' };
  const ONLINE_PAY = new Set(['card', 'bit', 'wallet']);
  const LEAD_SOURCE = { Form: 'טופס באתר', App: 'אפליקציה', Manual: 'הוזן ידנית', Import: 'ייבוא' };
  const LEAD_KIND = { New: 'warn', Contacted: 'info', Replied: 'info', Won: 'ok', Lost: 'idle', Duplicate: 'bad' };
  const AUT_STATUS = { ok: ['ok', 'הצליח'], warning: ['warn', 'דורש תשומת לב'], error: ['bad', 'נכשל'] };
  const TICKET_KIND = { open: 'warn', waiting: 'info', resolved: 'ok' };
  const TASK_KIND = { open: 'warn', in_progress: 'info', done: 'ok' };
  const NAV = [
    { id: 'dashboard', label: 'לוח בקרה', icon: 'dashboard' },
    { id: 'orders', label: 'הזמנות', icon: 'orders' },
    { id: 'documents', label: 'מסמכים וקבלות', icon: 'doc' },
    { id: 'customers', label: 'לקוחות', icon: 'users' },
    { id: 'leads', label: 'לידים', icon: 'leads' },
    { id: 'tickets', label: 'פניות שירות', icon: 'inbox' },
    { id: 'tasks', label: 'משימות', icon: 'tasks' },
    { id: 'products', label: 'מוצרים ומלאי', icon: 'box' },
    { id: 'automations', label: 'יומן אוטומציות', icon: 'bolt' },
    { id: 'more', label: 'נוספים', icon: 'more' },
    { id: 'settings', label: 'הגדרות', icon: 'settings' },
  ];
  // המסכים שתחת "נוספים": לא בתפריט הראשי, אבל עם כתובת משלהם
  const SUB = [
    { id: 'n8n', label: 'חיבור לשרת', icon: 'link', text: 'כתובת השרת וקוד הצוות, לוח בקרה חי, רשימות מ-Airtable ופעולות על הזמנות ומסמכים.' },
    { id: 'media', label: 'תיק תמונות', icon: 'image', text: 'לכל מוצר: מה מוצג בחנות, אילו צילומים חסרים ומאיפה להביא אותם.' },
    { id: 'data', label: 'ייצוא וייבוא נתונים', icon: 'download', text: 'הורדת כל הנתונים כקובץ JSON, תיקון ידני והעלאה חזרה. לפני כל ייבוא נשמר גיבוי.' },
  ];
  const SUB_IDS = new Set(SUB.map((x) => x.id));
  const TITLES = Object.fromEntries(NAV.concat(SUB).map((n) => [n.id, n.label]));

  function actionLabel(from, to) {
    if (from === 'return_requested' && to === 'delivered') return 'דחיית בקשת ההחזרה';
    return {
      paid: 'אישור התשלום והפקת מסמך',
      packing: 'העברה להכנה במחסן',
      shipped: 'סימון כנשלחה',
      delivered: 'סימון כנמסרה',
      return_requested: 'פתיחת בקשת החזרה',
      refunded: 'אישור ההחזרה וזיכוי',
      cancelled: 'ביטול ההזמנה',
    }[to] || to;
  }

  /* ---------- מצב ממשק ---------- */
  const state = {
    path: [],
    query: new URLSearchParams(),
    revealed: new Set(),
    orders: { tab: null, status: '', q: '' },
    customers: { q: '' },
    leads: { view: 'board', q: '' },
    tickets: { filter: 'open' },
    chatDrafts: {}, // טיוטת תשובה לכל צ'אט חי, כדי שהודעה חדשה מהלקוח (ציור מחדש) לא תמחק את מה שכבר הקלדתם
    tasks: { tab: 'open', role: null },
    products: { category: '', low: false, movesSku: '', move: { sku: '', reason: '', qty: '', note: '' } },
    documents: { type: '', status: '', q: '', server: null, msg: null },
    data: { pending: null, msg: null },
    media: { category: '', filter: '' },
    automations: { flow: '', status: '' },
    // מסך "חיבור ל-n8n": תוצאות אחרונות וטיוטות טפסים, כדי שציור מחדש לא ימחק אותן
    n8n: { dash: null, list: null, table: 'Orders', type: '', limit: '50', msg: {}, drafts: {} },
    focusAfter: null,
    addOpen: { leads: false, tasks: false, customers: false },
    // לוח הבקרה מהשרת: idle (עוד לא נטען) / loading / done. הנתונים עצמם ב-state.n8n.dash, משותפים למסך "חיבור לשרת"
    dashLive: { status: 'idle', error: '' },
    // הודעות תוצאה של טפסים (ליד, לקוח): נשמרות בציור מחדש ומתאפסות במעבר מסך
    formMsg: {},
    // שליחה שעוד לא הסתיימה: חוסם שליחה כפולה גם אם המסך צויר מחדש באמצע
    pending: { lead: false, customer: false },
  };
  let leads = [];
  let leadsWarning = null;
  let lastRole = null;

  /* ---------- כלים ---------- */
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayIso = () => isoDay(today());
  const role = () => db.session.staff();
  const can = (view) => !!role() && (ACCESS[role()] || []).includes(view);
  const roleName = (id) => (db.roles().find((r) => r.id === id) || {}).name || id;
  const customersById = () => Object.fromEntries(db.customers().map((c) => [c.id, c]));
  const shipName = (id) => (db.shippingMethods().find((m) => m.id === id) || {}).name || id;
  const payName = (id) => (db.paymentMethods().find((m) => m.id === id) || {}).name || id;
  const catName = (id) => (db.categories().find((c) => c.id === id) || {}).name || id;
  const normEmail = (v) => String(v || '').trim().toLowerCase();
  const itemsCount = (o) => o.lines.reduce((n, l) => n + l.qty, 0);
  const lastActivity = (t) => (t.messages.length ? t.messages[t.messages.length - 1].at : t.createdAt);
  /* פרטי משלוח: עמיד לשתי צורות הנתונים (shipping כאובייקט, או shipping כמחיר + אובייקט נפרד) */
  function shipInfo(o) {
    const info = o.shipping && typeof o.shipping === 'object' ? o.shipping : (o.delivery || o.shippingInfo || o.ship || {});
    const cost = typeof o.shipping === 'number' ? o.shipping : Number(o.shippingCost ?? o.shippingPrice ?? info.cost ?? 0);
    return { method: info.method || '', city: info.city || '', street: info.street || '', cost };
  }

  /* עברית: "פריט אחד" ולא "1 פריטים" */
  function plural(n, one, many) { return n === 1 ? one : `${UI.num(n)} ${many}`; }

  function ltr(textValue, cls) { return h('span', { class: `ltr${cls ? ` ${cls}` : ''}`, dir: 'ltr' }, textValue); }
  function link(href, ...children) { return h('a', { href }, ...children); }
  function orderLink(id) { return link(`#/orders/${encodeURIComponent(id)}`, ltr(id, 'mono')); }
  function heading(textValue, extra) { return h('h1', { id: 'page-title', tabindex: '-1' }, textValue, extra || null); }
  function pageHead(title, lede, actions) {
    return h('header', { class: 'page-head' },
      h('div', { class: 'page-title' }, heading(title), lede ? h('p', { class: 'lede' }, lede) : null),
      actions ? h('div', { class: 'page-actions' }, actions) : null);
  }
  function panel(title, body, opts) {
    const o = opts || {};
    const id = `p-${Math.random().toString(36).slice(2, 8)}`;
    return h('section', { class: `panel${o.cls ? ` ${o.cls}` : ''}`, 'aria-labelledby': id },
      h('div', { class: 'panel-head' }, h('h2', { id }, title, o.count !== undefined ? h('span', { class: 'count' }, ` · ${UI.num(o.count)}`) : null), o.action || null),
      body);
  }
  function empty(title, textValue, action) {
    return h('div', { class: 'empty' }, h('h2', {}, title), textValue ? h('p', {}, textValue) : null, action || null);
  }
  function table(caption, headers, rows, opts) {
    const o = opts || {};
    const thead = h('thead', {}, h('tr', {}, headers.map((x) => h('th', { scope: 'col', class: x.end ? 'end' : null }, x.sr ? h('span', { class: 'sr-only' }, x.label) : (x.label || x)))));
    const tbody = h('tbody', {}, rows);
    // טבלה רחבה נגללת הצידה בנייד: העוטף מקבל פוקוס ושם, כדי שאפשר לגלול גם במקלדת
    return h('div', { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': caption }, h('table', { class: `table${o.cls ? ` ${o.cls}` : ''}` }, h('caption', { class: 'sr-only' }, caption), thead, tbody));
  }
  function td(content, cls) { return h('td', { class: cls || null }, content); }
  function segmented(label, options, current, onPick) {
    return h('div', { class: 'seg-tabs', role: 'group', 'aria-label': label },
      options.map((op) => h('button', {
        type: 'button', 'aria-pressed': String(op.value === current),
        on: { click: () => onPick(op.value) },
      }, op.label, op.count !== undefined ? h('span', { class: 'seg-count' }, UI.num(op.count)) : null)));
  }
  function searchBox(id, label, value, onInput) {
    const input = h('input', { id, type: 'search', value, autocomplete: 'off', placeholder: label, dir: 'auto' });
    input.addEventListener('input', () => onInput(input.value));
    return h('div', { class: 'search' }, h('label', { for: id, class: 'sr-only' }, label), UI.icon('search'), input);
  }
  function selectBox(id, label, options, value, onChange, opts) {
    const select = h('select', { id });
    options.forEach((op) => select.append(h('option', { value: op.value, selected: op.value === value }, op.label)));
    select.addEventListener('change', () => onChange(select.value));
    return h('div', { class: `inline-field${(opts && opts.hideLabel) ? ' bare' : ''}` }, h('label', { for: id, class: (opts && opts.hideLabel) ? 'sr-only' : null }, label), select);
  }
  function liveCount(textValue) { return h('p', { class: 'result-count', role: 'status', 'aria-live': 'polite' }, textValue); }

  /* טופס הוספה מתקפל: נשאר פתוח אחרי שמירה ורינדור, כדי להוסיף כמה פריטים ברצף */
  function addPanel(key, label, form) {
    const d = h('details', { class: 'panel add-panel', open: !!state.addOpen[key] }, h('summary', {}, UI.icon('plus'), label), form);
    d.addEventListener('toggle', () => { state.addOpen[key] = d.open; });
    return d;
  }

  /* חיבור לשרת = כתובת שרת וקוד צוות שנשמר בלשונית הזאת (מסך "חיבור לשרת").
     בלי שניהם המערכת במצב הדגמה: הנתונים בדפדפן, ושום דבר מהטפסים לא נשלח לשרת */
  function serverConnected() {
    const s = api ? api.status() : null;
    return !!(s && s.configured && s.hasStaffKey);
  }
  const noDot = (v) => String(v || '').trim().replace(/[.]+$/u, '');

  /* הודעת תוצאה של טופס (role=status). m = { kind: ok|bad|warn|idle, text, href?, linkText? } */
  function msgChildren(m) { return m ? [m.text].concat(m.href ? [' ', link(m.href, m.linkText || 'לפרטים')] : []) : []; }
  function formMsg(key) {
    const m = state.formMsg[key];
    return h('p', { class: `api-result${m ? ` api-${m.kind}` : ''}`, id: `${key}-msg`, role: 'status', tabindex: '-1' }, msgChildren(m));
  }
  /* מעדכן במקום, בלי ציור מחדש, כדי לא למחוק את מה שבטופס */
  function setFormMsg(key, m) {
    state.formMsg[key] = m;
    const el = document.getElementById(`${key}-msg`);
    if (!el) return null;
    el.className = `api-result api-${m.kind}`;
    UI.clear(el).append(...msgChildren(m));
    return el;
  }

  /* פרטי קשר: מוסתרים חלקית, וחשיפה מלאה בלחיצה */
  function contactBlock(key, customer) {
    const shown = state.revealed.has(key);
    const box = h('dl', { class: 'kv contact' },
      h('dt', {}, 'מייל'), h('dd', {}, ltr(shown ? customer.email : UI.maskEmail(customer.email))),
      h('dt', {}, 'טלפון'), h('dd', {}, ltr(shown ? (customer.phone || '—') : UI.maskPhone(customer.phone))));
    const btn = h('button', {
      type: 'button', class: 'btn btn-ghost btn-sm', 'aria-pressed': String(shown), id: `reveal-${key}`,
      on: { click: () => { if (shown) state.revealed.delete(key); else state.revealed.add(key); state.focusAfter = `#reveal-${CSS.escape(key)}`; render('data'); } },
    }, UI.icon('eye'), shown ? 'הסתרת פרטים' : 'הצג פרטים');
    return h('div', { class: 'contact-wrap' }, box, btn);
  }

  /* חלון אישור (dialog מובנה: מלכודת פוקוס ו-Escape) */
  function confirmDialog(title, body, okLabel, danger) {
    return new Promise((resolve) => {
      const dlg = h('dialog', { class: 'confirm', 'aria-labelledby': 'dlg-title', 'aria-describedby': 'dlg-body' });
      const form = h('form', { method: 'dialog' },
        h('h2', { id: 'dlg-title' }, title),
        h('p', { id: 'dlg-body' }, body),
        h('div', { class: 'dlg-actions' },
          h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, value: 'ok' }, okLabel),
          h('button', { class: 'btn btn-ghost', value: 'cancel', autofocus: true }, 'חזרה')));
      dlg.append(form);
      document.body.append(dlg);
      /* לא סומכים רק על close: בחלק מהסביבות הוא לא נורה, ולכן מסיימים כבר ב-submit וב-cancel */
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        if (dlg.open) dlg.close(ok ? 'ok' : 'cancel');
        dlg.remove();
        resolve(ok);
      };
      form.addEventListener('submit', (ev) => { ev.preventDefault(); finish(!!ev.submitter && ev.submitter.value === 'ok'); });
      dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); finish(false); });
      dlg.addEventListener('close', () => finish(dlg.returnValue === 'ok'));
      dlg.showModal();
    });
  }

  /* ---------- לידים ---------- */
  async function loadLeads() {
    const res = await leadsStore.list();
    leadsWarning = res.warning;
    if (!res.warning && res.leads.length === 0 && !loadLeads.seeding) {
      loadLeads.seeding = true;
      for (const lead of LC.demoLeads()) {
        // eslint-disable-next-line no-await-in-loop
        await leadsStore.create({ Name: lead.Name, Email: lead.Email, Company: lead.Company, Status: lead.Status, Source: lead.Source, Interest: lead.Interest, Phone: lead.Phone });
      }
      loadLeads.seeding = false;
      const again = await leadsStore.list();
      leads = again.leads;
      return leads;
    }
    leads = res.leads;
    return leads;
  }

  /* ---------- ניתוב ---------- */
  function parseHash() {
    const raw = (location.hash || '').replace(/^#\/?/u, '');
    const [path, query] = raw.split('?');
    state.path = path.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
    state.query = new URLSearchParams(query || '');
  }

  /* עדכון נתונים מבחוץ (לשונית החנות) מצויר בפריים הבא. אם בינתיים כבר צוירנו, מדלגים */
  let renderSeq = 0;
  let renderQueued = false;
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    const seqAt = renderSeq;
    requestAnimationFrame(() => { renderQueued = false; if (renderSeq === seqAt) render('data'); });
  }

  function render(reason) {
    renderSeq += 1;
    const r = role();
    const signin = document.getElementById('signin');
    const shell = document.getElementById('shell');
    if (!r) {
      shell.hidden = true;
      signin.hidden = false;
      renderSignin();
      document.title = 'כניסת צוות · Shon Electronics';
      if (reason === 'route' || reason === 'signout') document.getElementById('signin-title').focus();
      lastRole = null;
      return;
    }
    signin.hidden = true;
    shell.hidden = false;
    if (lastRole !== r) {
      // תפקיד חדש: מסננים ברירת מחדל לפי התפקיד
      state.orders.tab = r === 'ops' ? 'fulfil' : 'open';
      state.tasks.role = r === 'manager' ? 'all' : r;
      lastRole = r;
    }
    if (!state.path.length) { location.replace(`#/${DEFAULT_ROUTE[r]}`); return; }
    if (reason === 'route') state.formMsg = {};

    // שמירת פוקוס בעדכון נתונים
    const active = document.activeElement;
    const keep = reason === 'data' && active && active.id && main.contains(active) ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;
    const scrollY = window.scrollY;

    renderNav();
    UI.clear(main);
    const view = state.path[0];
    const title = TITLES[view] || 'לא נמצא';
    if (!TITLES[view]) {
      main.append(h('div', { class: 'page' }, pageHead('העמוד לא נמצא'), empty('אין כאן מסך', 'הכתובת לא מוכרת במערכת.', link('#/dashboard', 'ללוח הבקרה'))));
    } else if (!can(view)) {
      main.append(h('div', { class: 'page' }, pageHead(title), empty('אין גישה לתפקיד הזה', `המסך "${title}" פתוח לתפקידים אחרים. אפשר לעבור תפקיד ביציאה וכניסה מחדש.`, link(`#/${DEFAULT_ROUTE[r]}`, 'למסך הראשי שלי'))));
    } else {
      VIEWS[view](state.path[1]);
      // מסך שתחת "נוספים": קישור חזרה בראש העמוד
      const pg = SUB_IDS.has(view) ? main.querySelector('.page') : null;
      if (pg) pg.prepend(h('nav', { class: 'crumbs', 'aria-label': 'מיקום' }, link('#/more', UI.icon('chevron', 'crumb-ico'), 'נוספים')));
    }
    const h1 = main.querySelector('h1');
    document.title = `${h1 ? h1.textContent.trim() : title} · מערכת ניהול · Shon Electronics`;

    if (reason === 'route' && h1) {
      h1.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      document.getElementById('route-live').textContent = h1.textContent.trim();
    } else if (state.focusAfter) {
      const target = main.querySelector(state.focusAfter) || h1;
      if (target) target.focus({ preventScroll: true });
      state.focusAfter = null;
      window.scrollTo(0, scrollY);
    } else if (keep) {
      const again = document.getElementById(keep.id);
      if (again) {
        again.focus({ preventScroll: true });
        try { if (keep.start !== null && keep.start !== undefined) again.setSelectionRange(keep.start, keep.end); } catch (error) { /* לא שדה טקסט */ }
      }
      window.scrollTo(0, scrollY);
    } else if (reason === 'data') {
      window.scrollTo(0, scrollY);
    }
  }

  /* ---------- כניסה ---------- */
  /* כניסה עם שם משתמש וסיסמה. הודעת שגיאה אחת, שלא מגלה אם שם המשתמש קיים */
  function renderSignin() {
    const host = document.getElementById('signin-host');
    if (host.firstChild) return;
    const formErr = h('p', { class: 'form-err', id: 'staff-signin-err', role: 'alert' });
    const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'כניסה');
    const form = h('form', { class: 'signin-form stack', novalidate: true, 'aria-describedby': 'staff-signin-err' },
      formErr,
      UI.field({ id: 'staff-user', name: 'username', label: 'שם משתמש', dir: 'ltr', autocomplete: 'username', maxlength: 40 }),
      UI.passwordField({ id: 'staff-pass', name: 'password', label: 'סיסמה', autocomplete: 'current-password' }),
      submit);
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      formErr.textContent = '';
      const res = await db.session.staffSignIn(form.querySelector('#staff-user').value, form.querySelector('#staff-pass').value);
      busy = false;
      submit.disabled = false;
      submit.removeAttribute('aria-busy');
      if (!res.ok) {
        if (res.field) { UI.showErrors(form, { [res.field]: res.error }, { username: 'staff-user', password: 'staff-pass' }); return; }
        UI.showErrors(form, {}, {});
        formErr.textContent = res.error;
        form.querySelector('#staff-pass').value = '';
        form.querySelector(res.locked ? '#staff-user' : '#staff-pass').focus();
        return;
      }
      form.reset();
      const ro = db.roles().find((x) => x.id === res.role);
      history.replaceState(null, '', `#/${DEFAULT_ROUTE[res.role]}`);
      parseHash();
      render('route');
      UI.toast(`נכנסת בתפקיד ${ro ? ro.name : res.role}`);
    });
    // כניסה להדגמה (לבודקי הפרויקט) ראשונה בכרטיס: בוחרים תפקיד ונכנסים.
    // הכפתור ממלא את הטופס ושולח אותו, כך שהבדיקה זהה לכניסה רגילה. מתחתיה הכניסה הרגילה עם שם משתמש וסיסמה
    const demo = window.SE_DEMO_LOGINS && window.SE_DEMO_LOGINS.staff;
    if (demo && demo.length) {
      host.append(h('section', { class: 'demo-box', 'aria-labelledby': 'demo-title' },
        h('h2', { id: 'demo-title', class: 'demo-title' }, 'כניסה להדגמה'),
        h('p', { class: 'demo-lede' }, 'בוחרים תפקיד ונכנסים בלחיצה אחת.'),
        h('div', { class: 'demo-btns' }, demo.map((a) => h('button', {
          type: 'button', class: 'btn btn-ghost demo-btn',
          on: { click: () => { form.querySelector('#staff-user').value = a.username; form.querySelector('#staff-pass').value = a.password; form.requestSubmit(); } },
        }, h('span', { class: 'demo-name' }, a.label), h('span', { class: 'demo-about' }, a.about))))),
      h('p', { class: 'signin-or' }, h('span', {}, 'או כניסה עם שם משתמש וסיסמה')));
    }
    host.append(form);
  }

  /* ---------- ניווט צד ---------- */
  function counts() {
    const orders = db.orders();
    const t = todayIso();
    const r = role();
    return {
      orders: orders.filter((o) => SD.ORDER_STATUS[o.status].open).length,
      tickets: db.tickets().filter((x) => x.status === 'open').length + db.chats().filter((x) => x.status === 'waiting').length,
      tasks: db.tasks().filter((x) => x.status !== 'done' && x.due <= t && (r === 'manager' || x.role === r)).length,
      leads: leads.filter((l) => l.Status === 'New').length,
      products: db.products().filter((p) => !p.preorder && p.stock <= 3).length,
    };
  }
  const BADGE_WORD = { orders: 'פתוחות', tickets: 'ממתינות לטיפול', tasks: 'להיום', leads: 'חדשים', products: 'במלאי נמוך' };

  function renderNav() {
    const list = document.getElementById('nav-list');
    UI.clear(list);
    const c = counts();
    const current = state.path[0];
    NAV.filter((n) => can(n.id)).forEach((n) => {
      const badge = c[n.id] ? h('span', { class: 'badge' }, h('span', { class: 'sr-only' }, ', '), UI.num(c[n.id]), h('span', { class: 'sr-only' }, ` ${BADGE_WORD[n.id]}`)) : null;
      const here = current === n.id ? 'page' : (n.id === 'more' && SUB_IDS.has(current) ? 'true' : null);
      list.append(h('li', {}, h('a', { href: `#/${n.id}`, class: 'nav-link', 'aria-current': here }, UI.icon(n.icon), h('span', { class: 'nav-label' }, n.label), badge)));
    });
    const who = UI.clear(document.getElementById('who-role'));
    who.append(roleName(role()));
    if (db.session.staffUser()) who.append(' · ', h('bdi', { dir: 'ltr' }, db.session.staffUser()));
    renderConn();
  }

  /* חיווי חיבור בתחתית התפריט: "מחובר" רק אחרי תשובה אמיתית מהשרת */
  function renderConn() {
    const host = document.getElementById('api-conn');
    if (!host) return;
    const s = api ? api.status() : { configured: false, reached: false };
    const on = s.configured && s.reached;
    const chip = UI.chip(on ? 'ok' : 'idle', on ? 'מחובר לשרת' : 'סביבת הדגמה');
    UI.clear(host).append(can('n8n') ? h('a', { href: '#/n8n', class: 'api-conn-link' }, chip, h('span', { class: 'sr-only' }, ', להגדרות החיבור')) : chip);
  }
  if (api) {
    api.onChange(() => {
      renderConn();
      // החיבור נותק (כתובת או קוד נמחקו): בפעם הבאה שיתחברו, לוח הבקרה ייטען מהשרת מחדש
      if (!serverConnected()) { state.dashLive = { status: 'idle', error: '' }; state.n8n.dash = null; }
    });
  }

  /* ================= מסכים ================= */
  const VIEWS = {};

  /* ---------- לוח בקרה ---------- */
  VIEWS.dashboard = function () {
    const orders = db.orders();
    const tickets = db.tickets();
    const tasks = db.tasks();
    const products = db.products();
    const r = role();
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const paidThisMonth = orders.filter((o) => o.payment.status === 'paid' && o.payment.paidAt && new Date(o.payment.paidAt) >= monthStart);
    const revenue = paidThisMonth.reduce((s, o) => s + o.total, 0);
    const awaiting = orders.filter((o) => o.status === 'received');
    const open = orders.filter((o) => SD.ORDER_STATUS[o.status].open);
    const openTickets = tickets.filter((t) => SD.TICKET_STATUS[t.status].open);
    const low = products.filter((p) => !p.preorder && p.stock <= 3);
    const t = todayIso();
    const dueTasks = tasks.filter((x) => x.status !== 'done' && x.due <= t);
    const overdue = dueTasks.filter((x) => x.due < t);

    const kpi = (label, value, context, href, linkText, kind) => h('li', { class: `kpi${kind ? ` kpi-${kind}` : ''}` },
      h('p', { class: 'kpi-label' }, label),
      h('p', { class: 'kpi-value num' }, value),
      h('p', { class: 'kpi-context' }, context),
      can(href.split('?')[0].replace('#/', '')) ? link(href, linkText, UI.icon('arrow')) : null);

    const kpis = h('ul', { class: 'kpis', 'aria-label': 'מדדים עיקריים' },
      kpi('הכנסות החודש', UI.money(revenue), `${plural(paidThisMonth.length, 'הזמנה אחת', 'הזמנות')} ששולמו מתחילת החודש, אחרי זיכויים`, '#/orders?tab=all', 'להזמנות'),
      kpi('ממתינות לתשלום', UI.num(awaiting.length), awaiting.length ? `${UI.money(awaiting.reduce((s, o) => s + o.total, 0))} לגבייה` : 'אין הזמנות שממתינות לתשלום', '#/orders?status=received', 'לגבייה', awaiting.length ? 'warn' : null),
      kpi('הזמנות פתוחות', UI.num(open.length), `${UI.num(open.filter((o) => ['paid', 'packing'].includes(o.status)).length)} לאריזה · ${UI.num(open.filter((o) => o.status === 'shipped').length)} בדרך ללקוח`, '#/orders?tab=open', 'לרשימה'),
      kpi('פניות פתוחות', UI.num(openTickets.length), `${UI.num(openTickets.filter((x) => x.status === 'open').length)} ממתינות לתשובה שלנו`, '#/tickets', 'לפניות', openTickets.some((x) => x.status === 'open') ? 'warn' : null),
      kpi('מלאי נמוך', UI.num(low.length), low.length ? `${UI.num(low.filter((p) => p.stock === 0).length)} אזלו · עד 3 יחידות במלאי` : 'כל המוצרים במלאי תקין', '#/products?low=1', 'למלאי', low.some((p) => p.stock === 0) ? 'bad' : null),
      kpi('משימות להיום', UI.num(dueTasks.length), overdue.length ? `${UI.num(overdue.length)} באיחור` : 'אין משימות באיחור', '#/tasks', 'למשימות', overdue.length ? 'bad' : null));

    // חשבוניות פתוחות ולידים לפי סטטוס: מהשרת כשיש חיבור ותשובה תקינה, אחרת מהנתונים בדפדפן.
    // התגית בכל כרטיס אומרת מאיפה המספרים. כל כרטיס מוצג רק למי שיש לו גישה למסך שלו
    const connected = serverConnected();
    const wantCards = can('documents') || can('leads');
    if (wantCards && connected && !state.n8n.dash && state.dashLive.status === 'idle') loadLiveDash();
    const cards = CC.dashCards({ connected, server: state.n8n.dash, local: { orders, leadCounts: LC.countByStatus(leads) }, statuses: LC.STATUSES });
    const srcTag = (src) => (src === 'server' ? UI.chip('ok', 'חי מהשרת') : UI.chip('idle', 'נתוני הדגמה'));
    const leadName = (s) => LC.STATUS_LABELS_HE[s] || (s === 'ללא' ? 'ללא סטטוס' : h('bdi', {}, s));
    const invCard = can('documents') ? panel('חשבוניות פתוחות', h('div', { class: 'dash-card' },
      h('p', { class: 'dash-value num' }, UI.num(cards.invoices.count), h('span', { class: 'sr-only' }, ' חשבוניות')),
      h('p', { class: 'dash-money num' }, UI.money(cards.invoices.total)),
      h('p', { class: 'hint' }, cards.invoices.count ? 'הופקו ועוד לא שולמו' : 'אין חשבוניות שממתינות לתשלום'),
      h('a', { class: 'dash-link', href: '#/documents?status=unpaid' }, 'למסמכים', UI.icon('arrow'))), { action: srcTag(cards.invoices.source), cls: 'dash-panel' }) : null;
    const leadsCard = can('leads') ? panel('לידים לפי סטטוס', h('div', { class: 'dash-card' },
      h('ul', { class: 'api-counts', role: 'list' }, cards.leads.rows.map((x) => h('li', {}, h('span', {}, leadName(x.status)), h('strong', { class: 'num' }, UI.num(x.count))))),
      h('p', { class: 'hint' }, `סה"כ ${UI.num(cards.leads.total)} לידים`),
      h('a', { class: 'dash-link', href: '#/leads' }, 'ללידים', UI.icon('arrow'))), { action: srcTag(cards.leads.source), cls: 'dash-panel' }) : null;
    let liveRow = null;
    if (wantCards && connected) {
      const L = state.dashLive;
      const loading = L.status === 'loading';
      const partial = state.n8n.dash && (cards.invoices.source === 'demo' || cards.leads.source === 'demo');
      const msg = loading ? 'טוענים את המספרים מהשרת…'
        : L.error ? `המספרים מהשרת לא נטענו: ${L.error}. מוצגים נתוני ההדגמה.`
          : state.n8n.dash ? `נטען מהשרת${state.n8n.dashAt ? ` ב-${UI.dateTime(state.n8n.dashAt)}` : ''}.${partial ? ' חלק מהנתונים חסר בתשובה, ולכן כרטיס מסומן "נתוני הדגמה" מציג את הנתונים בדפדפן.' : ''}` : '';
      const btn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'dash-live-btn', 'aria-busy': loading ? 'true' : null }, UI.icon('reset'), L.error ? 'ניסיון חוזר' : 'רענון מהשרת');
      btn.addEventListener('click', () => loadLiveDash('#dash-live-btn'));
      liveRow = h('div', { class: 'dash-live' }, h('p', { class: `api-result api-${loading ? 'idle' : L.error ? 'bad' : 'ok'}`, id: 'dash-live-msg', role: 'status' }, msg), btn);
    }
    const dashCards = invCard || leadsCard ? h('div', { class: 'stack' }, h('div', { class: 'two-col dash-cards' }, invCard, leadsCard), liveRow) : null;

    // מה פתוח עכשיו: לפי הצעד הבא
    const groupsDef = [
      { id: 'pay', title: 'ממתינות לתשלום', statuses: ['received'], hint: 'אין עדיין אישור מספק הסליקה או העברה שאושרה' },
      { id: 'pack', title: 'לארוז', statuses: ['paid'], hint: 'שולמו וממתינות למחסן' },
      { id: 'ship', title: 'לשלוח', statuses: ['packing'], hint: 'ארוזות וממתינות לשליח' },
      { id: 'ret', title: 'החזרות', statuses: ['return_requested'], hint: 'בקשות החזרה פתוחות' },
    ];
    const order = r === 'ops' ? ['pack', 'ship', 'ret', 'pay'] : r === 'sales' ? ['pay', 'ret', 'pack', 'ship'] : ['pay', 'pack', 'ship', 'ret'];
    const byId = customersById();
    const groups = h('div', { class: 'next-grid' }, order.map((gid) => {
      const g = groupsDef.find((x) => x.id === gid);
      const list = orders.filter((o) => g.statuses.includes(o.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return h('section', { class: 'next-group', 'aria-labelledby': `g-${g.id}` },
        h('h3', { id: `g-${g.id}` }, g.title, h('span', { class: 'count' }, ` · ${UI.num(list.length)}`)),
        h('p', { class: 'hint' }, g.hint),
        list.length ? h('ul', { class: 'mini-list' }, list.slice(0, 4).map((o) => h('li', {},
          orderLink(o.id),
          h('span', { class: 'mini-who' }, (byId[o.customerId] || {}).name || ''),
          h('span', { class: 'mini-meta num' }, UI.money(o.total), ' · ', UI.relDay(o.createdAt)))))
          : h('p', { class: 'mini-empty' }, 'אין כרגע'),
        list.length > 4 ? link(`#/orders?status=${g.statuses[0]}`, `עוד ${UI.num(list.length - 4)}`) : null);
    }));

    // משימות להיום: התפקיד שלי קודם
    const myFirst = dueTasks.slice().sort((a, b) => (a.role === r ? 0 : 1) - (b.role === r ? 0 : 1) || a.due.localeCompare(b.due) || (a.priority === 'high' ? -1 : 1));
    const taskList = myFirst.length
      ? h('ul', { class: 'task-list' }, myFirst.slice(0, 7).map((x) => taskItem(x, { compact: true })))
      : empty('אין משימות להיום', 'כל המשימות שמועדן הגיע טופלו.');

    const auts = db.automations().slice(0, 6);
    const autList = auts.length
      ? h('ul', { class: 'event-list' }, auts.map((a) => h('li', {},
        autChip(a.status),
        h('span', { class: 'event-text' }, a.text),
        h('span', { class: 'event-meta' }, SD.FLOWS[a.flow] || a.flow, ' · ', h('time', { datetime: a.at }, UI.dateTime(a.at))))))
      : empty('אין אירועים', '');

    main.append(h('div', { class: 'page' },
      pageHead(`שלום, ${roleName(r)}`, `${UI.date(new Date().toISOString())} · מה פתוח עכשיו, ומה הצעד הבא בכל דבר.`),
      kpis,
      dashCards,
      panel('מה פתוח עכשיו', groups, { cls: 'panel-next' }),
      h('div', { class: 'two-col' },
        panel('משימות להיום', taskList, { count: dueTasks.length, action: link('#/tasks', 'כל המשימות') }),
        can('automations')
          ? panel('אירועים אחרונים במערכת', autList, { action: link('#/automations', 'ליומן המלא') })
          : panel('אירועים אחרונים במערכת', autList))));
  };

  function autChip(status) {
    const [kind, label] = AUT_STATUS[status] || ['idle', status];
    return UI.chip(kind, label);
  }

  /* לוח הבקרה מהשרת (פעולת dashboard). נטען לבד פעם אחת כשנכנסים ללוח הבקרה עם חיבור, ושוב רק בכפתור.
     בזמן טעינה או אחרי כשל הכרטיסים מציגים את הנתונים בדפדפן, עם התגית "נתוני הדגמה" */
  async function loadLiveDash(focusSel) {
    if (!api || state.dashLive.status === 'loading') return;
    state.dashLive = { status: 'loading', error: '' };
    if (focusSel) { state.focusAfter = focusSel; render('data'); }
    let r;
    try { r = await api.staffCall('dashboard'); } catch (error) { r = { ok: false, status: 'network', message: '' }; }
    if (r.ok) {
      state.n8n.dash = r;
      state.n8n.dashAt = new Date().toISOString();
      state.dashLive = { status: 'done', error: '' };
    } else {
      state.dashLive = { status: 'done', error: noDot(failText(r)) || 'תקלה בחיבור' };
    }
    if (state.path[0] === 'dashboard' && role()) {
      if (focusSel) state.focusAfter = focusSel;
      render('data');
    }
  }

  /* ---------- הזמנות ---------- */
  VIEWS.orders = function (id) {
    if (id) return orderDetail(id);
    if (state.query.has('status')) { state.orders.status = state.query.get('status'); state.orders.tab = 'all'; }
    if (state.query.has('tab')) { state.orders.tab = state.query.get('tab'); state.orders.status = ''; }
    if (state.query.toString()) history.replaceState(null, '', '#/orders');
    state.query = new URLSearchParams();

    const all = db.orders();
    const byId = customersById();
    const isOpen = (o) => SD.ORDER_STATUS[o.status].open;
    const tabs = [
      { value: 'open', label: 'פתוחות', count: all.filter(isOpen).length },
      { value: 'fulfil', label: 'לאריזה ומשלוח', count: all.filter((o) => ['paid', 'packing'].includes(o.status)).length },
      { value: 'closed', label: 'סגורות', count: all.filter((o) => !isOpen(o)).length },
      { value: 'all', label: 'הכל', count: all.length },
    ];
    const results = h('div', { class: 'results' });
    const statusOptions = [{ value: '', label: 'כל הסטטוסים' }].concat(Object.keys(SD.ORDER_STATUS).map((s) => ({ value: s, label: SD.ORDER_STATUS[s].label })));

    function draw() {
      UI.clear(results);
      const q = state.orders.q.trim().toLowerCase();
      const list = all.filter((o) => {
        const tab = state.orders.tab;
        if (tab === 'open' && !isOpen(o)) return false;
        if (tab === 'closed' && isOpen(o)) return false;
        if (tab === 'fulfil' && !['paid', 'packing'].includes(o.status)) return false;
        if (state.orders.status && o.status !== state.orders.status) return false;
        if (q) {
          const c = byId[o.customerId] || {};
          return o.id.toLowerCase().includes(q) || String(c.name || '').toLowerCase().includes(q) || String(c.company || '').toLowerCase().includes(q);
        }
        return true;
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      results.append(liveCount(plural(list.length, 'הזמנה אחת', 'הזמנות')));
      if (!list.length) {
        results.append(empty('אין הזמנות שמתאימות לסינון', 'נסה לשנות את הלשונית, הסטטוס או החיפוש.'));
        return;
      }
      results.append(table('רשימת הזמנות', ['מס\' הזמנה', 'תאריך', 'לקוח', 'פריטים', { label: 'סה"כ', end: true }, 'תשלום', 'סטטוס'],
        list.map((o) => {
          const c = byId[o.customerId] || {};
          return h('tr', {},
            td(orderLink(o.id)),
            td(h('time', { datetime: o.createdAt }, UI.date(o.createdAt))),
            td(h('span', {}, c.name || '—', c.company ? h('span', { class: 'sub' }, c.company) : null)),
            td(h('span', {}, `${UI.num(itemsCount(o))} · `, h('span', { class: 'clip' }, o.lines[0].name))),
            td(UI.money(o.total), 'end num'),
            td(h('span', {}, payName(o.payment.method), h('span', { class: 'sub' }, PAY_STATUS[o.payment.status] || o.payment.status))),
            td(UI.orderChip(o.status)));
        }), { cls: 'orders-table' }));
    }

    const controls = h('div', { class: 'toolbar' },
      segmented('סינון הזמנות', tabs, state.orders.tab, (v) => { state.orders.tab = v; state.orders.status = ''; state.focusAfter = '.seg-tabs [aria-pressed="true"]'; render('data'); }),
      h('div', { class: 'toolbar-row' },
        selectBox('orders-status', 'סטטוס', statusOptions, state.orders.status, (v) => { state.orders.status = v; if (v) state.orders.tab = 'all'; state.focusAfter = '#orders-status'; render('data'); }),
        searchBox('orders-q', 'חיפוש לפי מס\' הזמנה או לקוח', state.orders.q, (v) => { state.orders.q = v; draw(); })));
    main.append(h('div', { class: 'page' }, pageHead('הזמנות', 'כל ההזמנות מהחנות, מהחדשה לישנה. פתוחה = עדיין יש צעד לבצע.'), controls, results));
    draw();
  };

  /* ---------- תשלום בהזמנה ---------- */
  const REJECT_REASON = {
    amount_mismatch: 'הסכום אצל הספק לא תואם להזמנה',
    double_payment: 'ההזמנה כבר שולמה, וזה תשלום שני',
    order_not_payable: 'ההזמנה כבר לא במצב לתשלום',
    order_not_found: 'ההזמנה לא נמצאה',
    unknown_payment: 'מזהה העסקה לא מוכר',
  };
  function confirmedByLabel(by) {
    if (CONFIRMED_BY[by]) return CONFIRMED_BY[by];
    if (String(by).startsWith('staff:')) return `אושר בידי ${BY_LABEL[by.slice(6)] || 'הצוות'}`;
    return by;
  }

  /* הצעד של התשלום בהזמנה שממתינה לו: העברה בנקאית = אישור עם אסמכתה; כרטיס/Bit/ארנק = בדיקה מול הספק בלבד */
  function paymentStep(o, r, note) {
    if (o.status !== 'received' || o.payment.status !== 'pending') return null;
    const payRoles = ACTION_ROLES.paid;
    const allowed = payRoles.includes(r);
    const who = payRoles.map(roleName).join(' או ');

    if (o.payment.method === 'bank') {
      if (!allowed) return h('p', { class: 'hint' }, `העברה בנקאית ממתינה. אישור קבלת ההעברה שמור ל${who}.`);
      const refInput = h('input', { id: 'bank-ref', name: 'reference', type: 'text', dir: 'ltr', autocomplete: 'off', maxlength: 30, required: true, 'aria-describedby': 'bank-ref-help bank-ref-err' });
      const form = h('form', { class: 'pay-confirm', novalidate: true },
        h('div', { class: 'field' },
          h('label', { for: 'bank-ref' }, 'מספר אסמכתה מהבנק'),
          refInput,
          h('p', { class: 'help', id: 'bank-ref-help' }, `בודקים בחשבון הבנק שנכנסו ${UI.money(o.total)} עם מספר ההזמנה ${o.id}, ומעתיקים את האסמכתה.`),
          h('p', { class: 'err', id: 'bank-ref-err' })),
        h('button', { type: 'submit', class: 'btn btn-primary' }, 'אישור קבלת ההעברה'));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const reference = refInput.value.trim();
        if (!/^[\p{L}\p{N}-]{3,30}$/u.test(reference)) {
          UI.showErrors(form, { reference: 'נא לכתוב את מספר האסמכתה מהבנק: 3 עד 30 תווים, אותיות, ספרות ומקף' }, { reference: 'bank-ref' });
          return;
        }
        const ok = await confirmDialog('אישור קבלת העברה',
          `ההעברה של ${UI.money(o.total)} להזמנה ${o.id} תירשם כהתקבלה עם אסמכתה ${reference}, ותופק חשבונית. אי אפשר לבטל את הפעולה הזאת.`,
          'אישור ההעברה', false);
        if (!ok) return;
        const res = db.confirmBankTransfer(o.id, { reference, by: r, note: note.value });
        if (res.ok) {
          state.focusAfter = '#order-status';
          render('data');
          UI.toast(`הזמנה ${o.id}: ההעברה אושרה · ${res.document.type} ${res.document.number}`);
        } else if (res.errors) {
          UI.showErrors(form, res.errors, { reference: 'bank-ref' });
        } else {
          UI.toast(res.error || 'הפעולה לא בוצעה', { kind: 'bad' });
        }
      });
      return h('div', { class: 'pay-box' },
        h('h3', {}, 'העברה בנקאית: ממתינים לכסף'),
        h('p', { class: 'hint' }, 'ההזמנה עוברת להכנה רק אחרי שההעברה נקלטה בחשבון ואושרה כאן.'),
        form);
    }

    if (!ONLINE_PAY.has(o.payment.method)) return null;
    const open = db.paymentsFor(o.id).find((p) => p.status === 'pending');
    let btn = null;
    if (open && allowed && pay) {
      btn = h('button', { type: 'button', class: 'btn btn-ghost', id: 'reconcile-btn' }, 'בדיקת מצב מול ספק הסליקה');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
        let res;
        try { res = await pay.reconcile(o.id); } catch (error) { res = { ok: false, status: 'unknown' }; }
        const msg = {
          paid: ['ok', 'הספק אישר את התשלום. ההזמנה סומנה כשולמה והופקה חשבונית'],
          pending: ['warn', 'אצל הספק התשלום עוד פתוח: הלקוח לא סיים לשלם'],
          expired: ['warn', 'דף התשלום פג תוקף בלי תשלום. הלקוח יכול לפתוח דף חדש מהאזור האישי'],
          declined: ['warn', 'הספק מדווח שהתשלום נדחה. ההזמנה ממתינה לתשלום'],
          cancelled: ['warn', 'הספק מדווח שהלקוח ביטל. ההזמנה ממתינה לתשלום'],
          duplicate: ['ok', 'התוצאה מהספק כבר נרשמה. לא שונה דבר'],
          nothing_pending: ['warn', 'אין ניסיון תשלום פתוח בהזמנה הזאת'],
        }[res.status] || ['bad', res.status === 'rejected'
          ? `התוצאה מהספק לא התקבלה: ${REJECT_REASON[res.reason] || res.reason}. נרשם ביומן האוטומציות`
          : 'לא התקבלה תשובה מהספק. אפשר לנסות שוב'];
        state.focusAfter = '#order-status';
        render('data');
        UI.toast(msg[1], { kind: msg[0] });
      });
    }
    return h('div', { class: 'pay-box' },
      h('h3', {}, open ? 'ממתינים לאישור מספק הסליקה' : 'הלקוח עוד לא השלים תשלום'),
      h('p', { class: 'hint' }, 'ההזמנה מסומנת כשולמה רק אחרי אישור חתום מספק הסליקה. אין כאן סימון ידני, כדי שלא תצא הזמנה בלי כסף.'),
      open
        ? h('p', { class: 'hint' }, allowed ? 'הלקוח אומר ששילם ואין אישור? בודקים מול הספק. הבדיקה מעדכנת את ההזמנה לפי מה שהספק מדווח.' : `בדיקה מול הספק שמורה ל${who}.`)
        : h('p', { class: 'hint' }, 'הלקוח יכול לשלם מהאזור האישי, בכפתור "לתשלום".'),
      btn);
  }

  /* כל ניסיונות התשלום בהזמנה, מהחדש לישן. בלי פרטי כרטיס: אין כאלה במערכת */
  function paymentAttempts(o) {
    const list = db.paymentsFor(o.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!list.length) return h('p', { class: 'hint' }, o.payment.method === 'bank' ? 'עוד לא אושרה העברה.' : 'עוד לא נפתח דף תשלום.');
    return h('ul', { class: 'pay-attempts' }, list.map((p) => h('li', {},
      h('div', { class: 'pa-head' },
        UI.chip(ATTEMPT_KIND[p.status] || 'idle', SD.PAYMENT_STATUS[p.status] || p.status),
        h('span', { class: 'num' }, UI.money(p.amount))),
      h('dl', { class: 'kv' },
        h('dt', {}, p.provider === 'bank' ? 'אסמכתה' : 'מזהה אצל הספק'), h('dd', {}, ltr(p.providerRef || '—', 'mono')),
        p.txId ? [h('dt', {}, 'מזהה עסקה'), h('dd', {}, ltr(p.txId, 'mono'))] : null,
        p.method === 'card' && p.installments > 1 ? [h('dt', {}, 'תשלומים'), h('dd', { class: 'num' }, UI.num(p.installments))] : null,
        h('dt', {}, 'נפתח'), h('dd', {}, h('time', { datetime: p.createdAt }, UI.dateTime(p.createdAt))),
        p.confirmedAt ? [h('dt', {}, p.status === 'paid' ? 'אושר' : 'עודכן'), h('dd', {}, h('time', { datetime: p.confirmedAt }, UI.dateTime(p.confirmedAt)), p.confirmedBy ? h('span', { class: 'sub' }, confirmedByLabel(p.confirmedBy)) : null)] : null))));
  }

  function orderDetail(id) {
    const o = db.order(id);
    if (!o) {
      main.append(h('div', { class: 'page' }, pageHead('ההזמנה לא נמצאה'), empty('אין הזמנה עם המספר הזה', '', link('#/orders', 'לכל ההזמנות'))));
      return;
    }
    const c = db.customer(o.customerId) || { name: '—' };
    const r = role();
    const st = SD.ORDER_STATUS[o.status];
    const ship = shipInfo(o);

    const lines = table('פריטים בהזמנה', ['מוצר', { label: 'כמות', end: true }, { label: 'מחיר', end: true }, { label: 'סה"כ', end: true }],
      o.lines.map((l) => h('tr', {},
        td(h('span', {}, l.name, l.preorder ? h('span', { class: 'sub' }, 'הזמנה מוקדמת') : null, h('span', { class: 'sub' }, ltr(l.sku, 'mono')))),
        td(UI.num(l.qty), 'end num'), td(UI.money(l.price), 'end num'), td(UI.money(l.price * l.qty), 'end num'))));
    const sums = h('dl', { class: 'sums' },
      h('dt', {}, 'סכום ביניים'), h('dd', { class: 'num' }, UI.money(o.subtotal)),
      h('dt', {}, ship.method ? `משלוח · ${shipName(ship.method)}` : 'משלוח'), h('dd', { class: 'num' }, ship.cost ? UI.money(ship.cost) : 'חינם'),
      h('dt', { class: 'total' }, 'סה"כ לתשלום'), h('dd', { class: 'total num' }, UI.money(o.total)),
      h('dt', { class: 'vat' }, 'מתוכו מע"מ 18%'), h('dd', { class: 'vat num' }, UI.money2(o.vat)));

    const timeline = h('ol', { class: 'timeline' }, o.timeline.slice().reverse().map((e) => h('li', { class: `tl-${e.status}` },
      h('span', { class: 'tl-dot', 'aria-hidden': 'true' }),
      h('div', {},
        h('p', { class: 'tl-title' }, e.title || (SD.ORDER_STATUS[e.status] || {}).label || e.status),
        h('p', { class: 'tl-meta' }, h('time', { datetime: e.at }, UI.dateTime(e.at)), ' · ', BY_LABEL[e.by] || e.by),
        e.note ? h('p', { class: 'tl-note' }, e.note) : null))));

    // פעולות. "שולמה" לא מופיע כאן כפתור: הוא נקבע רק באישור מהספק או באישור העברה עם אסמכתה (למטה)
    const next = db.allowedNext(o.status).filter((s) => s !== 'paid');
    const note = h('textarea', { id: 'status-note', rows: 2, maxlength: 300 });
    const payBox = paymentStep(o, r, note);
    const mine = next.filter((s) => (ACTION_ROLES[s] || []).includes(r));
    const others = next.filter((s) => !(ACTION_ROLES[s] || []).includes(r));
    const doAction = async (to) => {
      const danger = to === 'cancelled' || to === 'refunded';
      if (danger || (o.status === 'return_requested' && to === 'delivered')) {
        const body = to === 'cancelled'
          ? `ההזמנה ${o.id} תבוטל. המלאי יחזור${o.payment.status === 'paid' ? ', ותופק חשבונית זיכוי על מלוא הסכום' : ''}. אי אפשר לבטל את הפעולה הזאת.`
          : to === 'refunded'
            ? `יופק זיכוי של ${UI.money(o.total)} ללקוח על הזמנה ${o.id}. אי אפשר לבטל את הפעולה הזאת.`
            : `בקשת ההחזרה תידחה וההזמנה תחזור למצב "נמסרה".`;
        const ok = await confirmDialog(actionLabel(o.status, to), body, actionLabel(o.status, to), to !== 'delivered');
        if (!ok) return;
      }
      const res = db.updateOrderStatus(o.id, to, { by: r, note: note.value });
      if (res.ok) {
        state.focusAfter = '#order-status';
        render('data');
        const doc = to === 'paid' && res.order.documents.length ? ` · ${res.order.documents[res.order.documents.length - 1].type} ${res.order.documents[res.order.documents.length - 1].number}` : '';
        UI.toast(`הזמנה ${o.id}: ${SD.ORDER_STATUS[to].label}${doc}`);
      } else {
        UI.toast(res.error || 'הפעולה לא בוצעה', { kind: 'bad' });
      }
    };
    const actions = next.length || payBox
      ? h('div', { class: 'actions-box' },
        payBox,
        mine.length ? h('div', { class: 'action-btns' }, mine.map((s) => h('button', {
          type: 'button', class: `btn ${s === 'cancelled' || s === 'refunded' ? 'btn-danger-ghost' : (s === mine[0] ? 'btn-primary' : 'btn-ghost')}`,
          on: { click: () => doAction(s) },
        }, actionLabel(o.status, s)))) : null,
        others.length ? h('p', { class: 'hint' }, `${others.map((s) => actionLabel(o.status, s)).join(', ')}: שמור ל${[...new Set(others.flatMap((s) => ACTION_ROLES[s]).filter((x) => x !== r))].map(roleName).join(' או ')}.`) : null,
        mine.length || (payBox && payBox.querySelector('form')) ? h('div', { class: 'field' }, h('label', { for: 'status-note' }, 'הערה לציר הזמן', h('span', { class: 'opt' }, ' (לא חובה)')), note) : null)
      : h('p', { class: 'hint' }, 'ההזמנה סגורה. אין צעד נוסף.');

    const docs = o.documents.length
      ? h('ul', { class: 'doc-list' }, o.documents.map((d) => h('li', {},
        h('span', {}, d.type, ' ', ltr(d.number, 'mono')),
        h('span', { class: 'sub' }, UI.date(d.issuedAt), ' · ', h('span', { class: 'num' }, UI.money(d.amount))),
        // המסמך המלא להדפסה (הדמיה): app/invoice/
        h('a', { class: 'doc-open', href: `../invoice/#/${encodeURIComponent(o.id)}/${encodeURIComponent(d.number)}`, target: '_blank', rel: 'noopener' },
          'הצגה והדפסה', h('span', { class: 'sr-only' }, ` של ${d.type} ${d.number} (נפתח בלשונית חדשה)`)))))
      : h('p', { class: 'hint' }, 'עדיין לא הופק מסמך. חשבונית מופקת אוטומטית כשההזמנה מסומנת כשולמה.');

    const side = h('div', { class: 'detail-side' },
      panel('לקוח', h('div', { class: 'stack' },
        h('p', { class: 'big-name' }, can('customers') ? link(`#/customers/${encodeURIComponent(c.id)}`, c.name) : c.name,
          h('span', { class: 'sub' }, c.type === 'B2B' ? `עסקי · ${c.company || ''}` : 'פרטי', c.city ? ` · ${c.city}` : '')),
        contactBlock(`o-${o.id}`, c))),
      panel('משלוח ותשלום', h('dl', { class: 'kv' },
        h('dt', {}, 'משלוח'), h('dd', {}, ship.method ? shipName(ship.method) : '—'),
        h('dt', {}, 'כתובת'), h('dd', {}, [ship.street, ship.city || c.city].filter(Boolean).join(', ') || '—'),
        h('dt', {}, 'מעקב'), h('dd', {}, o.tracking ? h('span', {}, ltr(o.tracking.number, 'mono'), h('span', { class: 'sub' }, o.tracking.carrier)) : 'עוד לא נשלחה'),
        h('dt', {}, 'אמצעי תשלום'), h('dd', {}, payName(o.payment.method), o.payment.method === 'card' && (o.payment.installments || 1) > 1 ? h('span', { class: 'sub' }, `${UI.num(o.payment.installments)} תשלומים`) : null),
        h('dt', {}, 'מצב תשלום'), h('dd', {}, PAY_STATUS[o.payment.status] || o.payment.status, o.payment.paidAt ? h('span', { class: 'sub' }, UI.dateTime(o.payment.paidAt)) : null))),
      panel('ניסיונות תשלום', paymentAttempts(o), { count: db.paymentsFor(o.id).length }),
      panel('מסמכים', docs));

    main.append(h('div', { class: 'page' },
      h('nav', { class: 'crumbs', 'aria-label': 'מיקום' }, link('#/orders', UI.icon('chevron', 'crumb-ico'), 'הזמנות')),
      h('header', { class: 'page-head' },
        h('div', { class: 'page-title' },
          h('h1', { id: 'page-title', tabindex: '-1' }, 'הזמנה ', ltr(o.id, 'mono')),
          h('p', { class: 'lede' }, `התקבלה ${UI.dateTime(o.createdAt)} · ${plural(itemsCount(o), 'פריט אחד', 'פריטים')} · ${UI.money(o.total)}`)),
        h('div', { class: 'page-actions', id: 'order-status', tabindex: '-1' }, h('span', { class: 'sr-only' }, 'סטטוס: '), UI.orderChip(o.status), h('span', { class: 'status-long' }, st.label))),
      h('div', { class: 'detail' },
        h('div', { class: 'detail-main' },
          panel('הצעד הבא', actions, { cls: 'panel-actions' }),
          panel('פריטים', h('div', {}, lines, sums)),
          o.note ? panel('הערות', h('p', {}, o.note)) : null,
          panel('ציר זמן', timeline)),
        side)));
  }

  /* ---------- לקוחות ---------- */
  VIEWS.customers = function (id) {
    if (id) return customerDetail(id);
    const orders = db.orders();
    const rows = db.customers().map((c) => {
      const mine = orders.filter((o) => o.customerId === c.id);
      const paid = mine.filter((o) => o.payment.status === 'paid');
      const last = mine.map((o) => o.createdAt).sort().pop() || null;
      return { c, count: mine.length, ltv: paid.reduce((s, o) => s + o.total, 0), last };
    });
    const results = h('div', { class: 'results' });
    function draw() {
      UI.clear(results);
      const q = state.customers.q.trim().toLowerCase();
      const list = rows.filter(({ c }) => !q || [c.name, c.email, c.company, c.city].some((v) => String(v || '').toLowerCase().includes(q)))
        .sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')));
      results.append(liveCount(plural(list.length, 'לקוח אחד', 'לקוחות')));
      if (!list.length) { results.append(empty('לא נמצאו לקוחות', 'נסה חיפוש אחר.')); return; }
      results.append(table('רשימת לקוחות', ['שם', 'סוג', 'עיר', { label: 'הזמנות', end: true }, { label: 'סך רכישות', end: true }, 'הזמנה אחרונה', 'דיוור'],
        list.map(({ c, count, ltv, last }) => h('tr', {},
          td(link(`#/customers/${encodeURIComponent(c.id)}`, c.name)),
          td(h('span', {}, c.type === 'B2B' ? 'עסקי' : 'פרטי', c.company ? h('span', { class: 'sub' }, c.company) : null)),
          td(c.city || '—'),
          td(UI.num(count), 'end num'),
          td(UI.money(ltv), 'end num'),
          td(last ? h('time', { datetime: last }, UI.date(last)) : '—'),
          td(c.marketing ? UI.chip('ok', 'מאשר/ת דיוור') : UI.chip('idle', 'לא מאשר/ת'))))));
    }

    // לקוח חדש: תמיד נשמר בדפדפן, גם בחיבור לשרת, כי בשרת אין פעולה ליצירת לקוח (שם הכרטיס נפתח עם ההזמנה הראשונה)
    const cmap = { name: 'cust-name', email: 'cust-email', phone: 'cust-phone', city: 'cust-city', company: 'cust-company' };
    const cForm = h('form', { class: 'add-form', novalidate: true, 'aria-labelledby': 'customer-form-title' },
      h('h2', { id: 'customer-form-title' }, 'לקוח חדש'),
      h('p', { class: 'form-mode' }, UI.chip('idle', 'נשמר בדפדפן'),
        h('span', {}, 'הלקוח נשמר במערכת בדפדפן הזה, גם כשיש חיבור לשרת. בשרת אין פעולה ליצירת לקוח: שם כרטיס לקוח נפתח עם ההזמנה הראשונה שלו, וליד עם אותו מייל מקושר אליו.')),
      h('div', { class: 'form-grid' },
        UI.field({ id: 'cust-name', name: 'name', label: 'שם מלא', maxlength: 80 }),
        UI.field({ id: 'cust-email', name: 'email', label: 'מייל', type: 'email', dir: 'ltr', inputmode: 'email', maxlength: 120 }),
        UI.field({ id: 'cust-phone', name: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr', inputmode: 'tel', maxlength: 20 }),
        UI.field({ id: 'cust-city', name: 'city', label: 'עיר', maxlength: 60 }),
        UI.field({ id: 'cust-company', name: 'company', label: 'חברה', optional: true, maxlength: 80, help: 'עם שם חברה הלקוח נרשם כלקוח עסקי' })),
      h('label', { class: 'check', for: 'cust-marketing' }, h('input', { type: 'checkbox', id: 'cust-marketing', name: 'marketing' }), 'הלקוח/ה אישר/ה לקבל דיוור שיווקי'),
      formMsg('customer'),
      h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-primary', type: 'submit', id: 'cust-save' }, UI.icon('plus'), 'שמירת הלקוח')));
    cForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (state.pending.customer) return;
      state.pending.customer = true;
      try {
        const val = (k) => cForm.querySelector(`#cust-${k}`).value;
        const res = db.addCustomer({ name: val('name'), email: val('email'), phone: val('phone'), city: val('city'), company: val('company'), marketing: cForm.querySelector('#cust-marketing').checked });
        if (!res.ok) {
          setFormMsg('customer', res.existing
            ? { kind: 'bad', text: `הלקוח לא נשמר: כבר יש לקוח עם המייל הזה (${res.existing.name}).`, href: `#/customers/${encodeURIComponent(res.existing.id)}`, linkText: 'לכרטיס הקיים' }
            : { kind: 'bad', text: 'הלקוח לא נשמר. תקנו את השדות המסומנים ונסו שוב.' });
          UI.showErrors(cForm, res.errors || {}, cmap);
          return;
        }
        state.formMsg.customer = { kind: 'ok', text: `הלקוח ${res.customer.name} נשמר (${res.customer.id}).`, href: `#/customers/${encodeURIComponent(res.customer.id)}`, linkText: 'לכרטיס הלקוח' };
        state.customers.q = '';
        state.focusAfter = '#customer-msg';
        render('data');
      } finally {
        state.pending.customer = false;
      }
    });

    main.append(h('div', { class: 'page' },
      pageHead('לקוחות', 'כרטיס לקוח נפתח אוטומטית בהזמנה הראשונה. מייל זהה מצטרף לכרטיס הקיים.'),
      h('div', { class: 'toolbar' }, h('div', { class: 'toolbar-row' }, searchBox('customers-q', 'חיפוש לפי שם, מייל, חברה או עיר', state.customers.q, (v) => { state.customers.q = v; draw(); }))),
      results,
      addPanel('customers', 'הוספת לקוח חדש', cForm)));
    draw();
  };

  function customerDetail(id) {
    const c = db.customer(id);
    if (!c) { main.append(h('div', { class: 'page' }, pageHead('הלקוח לא נמצא'), empty('אין לקוח עם המזהה הזה', '', link('#/customers', 'לכל הלקוחות')))); return; }
    const orders = db.ordersFor(id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const tickets = db.ticketsFor(id);
    const matching = leads.filter((l) => normEmail(l.Email) === normEmail(c.email));
    const ltv = orders.filter((o) => o.payment.status === 'paid').reduce((s, o) => s + o.total, 0);

    const ordersBox = orders.length
      ? table('הזמנות של הלקוח', ['מס\' הזמנה', 'תאריך', { label: 'סה"כ', end: true }, 'סטטוס'], orders.map((o) => h('tr', {},
        td(orderLink(o.id)), td(UI.date(o.createdAt)), td(UI.money(o.total), 'end num'), td(UI.orderChip(o.status)))))
      : empty('אין הזמנות', '');
    const ticketsBox = tickets.length
      ? h('ul', { class: 'plain-list' }, tickets.map((t) => h('li', {},
        link(`#/tickets/${encodeURIComponent(t.id)}`, t.subject), ' ', UI.chip(TICKET_KIND[t.status], SD.TICKET_STATUS[t.status].label),
        h('span', { class: 'sub' }, `${SD.TICKET_TYPES[t.type]} · ${UI.date(t.createdAt)}`))))
      : h('p', { class: 'hint' }, 'אין פניות שירות.');
    const leadsBox = matching.length
      ? h('ul', { class: 'plain-list' }, matching.map((l) => h('li', {}, UI.chip(LEAD_KIND[l.Status] || 'idle', LC.STATUS_LABELS_HE[l.Status] || l.Status), ' ', l.Interest || 'ליד', h('span', { class: 'sub' }, LEAD_SOURCE[l.Source] || l.Source))))
      : h('p', { class: 'hint' }, 'אין לידים עם המייל הזה.');

    main.append(h('div', { class: 'page' },
      h('nav', { class: 'crumbs', 'aria-label': 'מיקום' }, link('#/customers', UI.icon('chevron', 'crumb-ico'), 'לקוחות')),
      pageHead(c.name, `${c.type === 'B2B' ? `לקוח עסקי · ${c.company || ''}` : 'לקוח פרטי'} · ${c.city || ''} · לקוח מאז ${UI.date(c.since)}`),
      h('div', { class: 'detail' },
        h('div', { class: 'detail-main' },
          panel('הזמנות', ordersBox, { count: orders.length }),
          panel('פניות שירות', ticketsBox, { count: tickets.length }),
          panel('לידים קשורים', leadsBox)),
        h('div', { class: 'detail-side' },
          panel('פרטי קשר', contactBlock(`c-${c.id}`, c)),
          panel('סיכום', h('dl', { class: 'kv' },
            h('dt', {}, 'סך רכישות ששולמו'), h('dd', { class: 'num' }, UI.money(ltv)),
            h('dt', {}, 'הזמנות'), h('dd', { class: 'num' }, UI.num(orders.length)),
            h('dt', {}, 'דיוור שיווקי'), h('dd', {}, c.marketing ? `אישר/ה ב-${UI.date(c.marketingAt)}` : 'לא אישר/ה. אין לשלוח דיוור שיווקי.')))))));
  }

  /* ---------- לידים ---------- */
  VIEWS.leads = function () {
    const results = h('div', { class: 'results' });
    const statuses = LC.STATUSES;
    function draw() {
      UI.clear(results);
      const list = LC.sortLeads(LC.searchLeads(leads, { q: state.leads.q }), { by: 'Created', dir: 'desc' });
      const countsBy = LC.countByStatus(list);
      results.append(liveCount(`${UI.num(list.length)} לידים`));
      if (leadsWarning) results.append(h('p', { class: 'notice notice-warn' }, 'רשימת הלידים בדפדפן הזה לא נקראה כראוי. אפשר לאפס אותה בהגדרות.'));
      if (!list.length) { results.append(empty('אין לידים', state.leads.q ? 'אין התאמה לחיפוש.' : 'לידים חדשים יופיעו כאן מטופס יצירת הקשר בחנות או מהוספה ידנית.')); return; }
      const statusSelect = (l) => {
        const sid = `lead-st-${l.id}`;
        const sel = h('select', { id: sid, class: 'lead-status' });
        statuses.forEach((s) => sel.append(h('option', { value: s, selected: s === l.Status }, LC.STATUS_LABELS_HE[s])));
        sel.addEventListener('change', async () => {
          const res = await leadsStore.update(l.id, { Status: sel.value });
          if (res.ok) {
            await loadLeads();
            state.focusAfter = `#${CSS.escape(sid)}`;
            render('data');
            UI.toast(`${l.Name}: ${LC.STATUS_LABELS_HE[sel.value]}`);
          } else {
            UI.toast(Object.values(res.errors || {})[0] || res.message || 'העדכון נכשל', { kind: 'bad' });
          }
        });
        return h('div', { class: 'inline-field bare' }, h('label', { for: sid, class: 'sr-only' }, `סטטוס הליד של ${l.Name}`), sel);
      };
      if (state.leads.view === 'board') {
        results.append(h('div', { class: 'board-wrap', tabindex: '0', role: 'region', 'aria-label': 'לוח לידים לפי סטטוס' }, h('div', { class: 'board' }, statuses.map((s) => {
          const col = list.filter((l) => l.Status === s);
          return h('section', { class: 'board-col', 'aria-labelledby': `col-${s}` },
            h('h2', { id: `col-${s}`, class: 'board-head' }, UI.chip(LEAD_KIND[s] || 'idle', LC.STATUS_LABELS_HE[s]), h('span', { class: 'count num' }, UI.num(countsBy[s] || 0))),
            col.length ? h('ul', { class: 'cards' }, col.map((l) => h('li', { class: 'lead-card' },
              h('p', { class: 'lead-name' }, l.Name),
              l.Company ? h('p', { class: 'sub' }, l.Company) : null,
              l.Interest ? h('p', { class: 'lead-interest' }, l.Interest) : null,
              h('p', { class: 'lead-meta' }, ltr(UI.maskEmail(l.Email)), ' · ', LEAD_SOURCE[l.Source] || l.Source),
              statusSelect(l)))) : h('p', { class: 'mini-empty' }, 'ריק'));
        }))));
      } else {
        results.append(table('רשימת לידים', ['שם', 'חברה', 'עניין', 'מקור', 'נוצר', 'סטטוס'], list.map((l) => h('tr', {},
          td(h('span', {}, l.Name, h('span', { class: 'sub' }, ltr(UI.maskEmail(l.Email))))),
          td(l.Company || '—'), td(l.Interest || '—'), td(LEAD_SOURCE[l.Source] || l.Source),
          td(l.Created ? UI.date(l.Created) : '—'), td(statusSelect(l))))));
      }
    }

    // טופס הוספה. בחיבור לשרת הליד נשלח לשרת (lead.create) ולא נשמר ברשימה שכאן. במצב הדגמה הוא נשמר בדפדפן בלבד
    const toServer = serverConnected();
    const lmap = { Name: 'lead-name', Email: 'lead-email', Phone: 'lead-phone', Company: 'lead-company', Interest: 'lead-interest', Source: 'lead-source' };
    const submit = h('button', { class: 'btn btn-primary', type: 'submit', id: 'lead-save', disabled: state.pending.lead, 'aria-busy': state.pending.lead ? 'true' : null },
      UI.icon('plus'), toServer ? 'שליחת הליד לשרת' : 'הוספת ליד');
    const form = h('form', { class: 'add-form', novalidate: true, 'aria-labelledby': 'lead-form-title' },
      h('h2', { id: 'lead-form-title' }, 'ליד חדש'),
      toServer
        ? h('p', { class: 'form-mode' }, UI.chip('ok', 'נשלח לשרת'), h('span', {}, 'הליד נשלח לשרת ולא נשמר ברשימה שכאן, שמציגה את נתוני ההדגמה. רואים אותו במסך "חיבור לשרת", ברשימת הלידים.'))
        : h('p', { class: 'form-mode' }, UI.chip('idle', 'מצב הדגמה'), h('span', {}, 'אין חיבור לשרת, ולכן הליד נשמר בדפדפן הזה בלבד.')),
      h('div', { class: 'form-grid' },
        UI.field({ id: 'lead-name', label: 'שם מלא', autocomplete: 'off', maxlength: 80 }),
        UI.field({ id: 'lead-email', label: 'מייל', type: 'email', dir: 'ltr', inputmode: 'email', maxlength: 120 }),
        UI.field({ id: 'lead-phone', label: 'טלפון', type: 'tel', dir: 'ltr', optional: true, inputmode: 'tel', maxlength: 30 }),
        UI.field({ id: 'lead-company', label: 'חברה', optional: true, maxlength: 80 }),
        UI.field({ id: 'lead-interest', label: 'במה מתעניין/ת', optional: !toServer, maxlength: 300 }),
        // בשרת המקור נקבע לבד, ולכן הבחירה מוצגת רק במצב הדגמה
        toServer ? null : UI.field({ id: 'lead-source', label: 'מקור', type: 'select', value: 'Manual', options: LC.SOURCES.map((s) => ({ value: s, label: LEAD_SOURCE[s] || s })) })),
      formMsg('lead'),
      h('div', { class: 'form-actions' }, submit));
    /* אחרי await המסך אולי צויר מחדש: עובדים על הכפתור והטופס שמוצגים עכשיו */
    const liveSubmit = () => document.getElementById('lead-save') || submit;
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (state.pending.lead) return;
      const val = (k) => { const c = form.querySelector(`#lead-${k}`); return c ? c.value : ''; };
      const input = { Name: val('name'), Email: val('email'), Phone: val('phone'), Company: val('company'), Interest: val('interest') };

      if (toServer) {
        const prep = CC.leadForServer(input, LC);
        if (!prep.ok) {
          setFormMsg('lead', { kind: 'bad', text: 'הליד לא נשלח. תקנו את השדות המסומנים.' });
          UI.showErrors(form, prep.errors, lmap);
          return;
        }
        UI.showErrors(form, {}, lmap);
        state.pending.lead = true;
        busyBtn(submit, true);
        setFormMsg('lead', { kind: 'idle', text: 'שולחים את הליד לשרת…' });
        let res;
        try { res = await api.publicCall('lead.create', prep.payload); } catch (error) { res = { ok: false, status: 'network', message: '' }; }
        state.pending.lead = false;
        const out = CC.leadServerResult(res);
        const btn = liveSubmit();
        busyBtn(btn, false);
        if (out.ok && btn.form) btn.form.reset();
        const el = setFormMsg('lead', { kind: out.kind, text: out.text, href: out.ok && can('n8n') ? '#/n8n' : null, linkText: 'לחיבור לשרת' });
        if (el) el.focus();
        return;
      }

      state.pending.lead = true;
      busyBtn(submit, true);
      let res;
      try { res = await leadsStore.create({ ...input, Source: val('source') || 'Manual', Status: 'New' }); } catch (error) { res = { ok: false, error: 'storage', message: 'השמירה נכשלה' }; }
      state.pending.lead = false;
      busyBtn(liveSubmit(), false);
      if (!res.ok) {
        const dup = res.duplicateOf ? 'כבר יש ברשימה ליד עם המייל הזה.' : '';
        const el = setFormMsg('lead', { kind: 'bad', text: res.error === 'storage' ? `הליד לא נשמר: ${noDot(res.message)}.` : `הליד לא נשמר. ${dup || 'תקנו את השדות המסומנים ונסו שוב.'}` });
        // הפוקוס עובר לשדה השגוי הראשון. בלי שדה שגוי (תקלת שמירה), להודעה עצמה
        if (!UI.showErrors(liveSubmit().form || form, res.errors || {}, lmap) && el) el.focus();
        return;
      }
      await loadLeads();
      state.leads.q = '';
      state.formMsg.lead = { kind: 'ok', text: `הליד ${res.lead.Name} נשמר ברשימה בדפדפן הזה.` };
      state.focusAfter = '#lead-name';
      render('data');
      UI.toast(`הליד ${res.lead.Name} נוסף`);
    });

    main.append(h('div', { class: 'page' },
      pageHead('לידים', 'פניות של לקוחות פוטנציאליים. מייל שכבר קיים לא נפתח פעמיים.'),
      h('div', { class: 'toolbar' },
        segmented('תצוגה', [{ value: 'board', label: 'לוח' }, { value: 'list', label: 'רשימה' }], state.leads.view, (v) => { state.leads.view = v; state.focusAfter = '.seg-tabs [aria-pressed="true"]'; render('data'); }),
        h('div', { class: 'toolbar-row' }, searchBox('leads-q', 'חיפוש לפי שם, מייל או חברה', state.leads.q, (v) => { state.leads.q = v; draw(); }))),
      results,
      addPanel('leads', 'הוספת ליד ידנית', form)));
    draw();
  };

  /* ---------- פניות שירות ---------- */
  VIEWS.tickets = function (id) {
    if (id === 'chat') return chatDetail(state.path[2]);
    if (id) return ticketDetail(id);
    const all = db.tickets();
    const byId = customersById();
    const filters = [
      { value: 'open', label: 'ממתינות לנו', count: all.filter((t) => t.status === 'open').length },
      { value: 'waiting', label: 'ממתינות ללקוח', count: all.filter((t) => t.status === 'waiting').length },
      { value: 'resolved', label: 'טופלו', count: all.filter((t) => t.status === 'resolved').length },
      { value: 'all', label: 'הכל', count: all.length },
    ];
    const list = all.filter((t) => state.tickets.filter === 'all' || t.status === state.tickets.filter)
      .sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
    const body = list.length
      ? table('פניות שירות', ['פנייה', 'נושא', 'סוג', 'לקוח', 'הזמנה', 'עדכון אחרון', 'מצב'], list.map((t) => h('tr', {},
        td(link(`#/tickets/${encodeURIComponent(t.id)}`, ltr(t.id, 'mono'))),
        td(t.subject),
        td(SD.TICKET_TYPES[t.type] || t.type),
        td((byId[t.customerId] || {}).name || '—'),
        td(t.orderId ? orderLink(t.orderId) : '—'),
        td(UI.relDay(lastActivity(t))),
        td(UI.chip(TICKET_KIND[t.status], SD.TICKET_STATUS[t.status].label)))))
      : empty('אין פניות כאן', state.tickets.filter === 'open' ? 'כל הפניות נענו.' : '');
    main.append(h('div', { class: 'page' },
      pageHead('פניות שירות', 'פניות מהאזור האישי של הלקוחות: החזרות, אחריות, משלוחים ושאלות. למעלה: שיחות מהצ\'אט באתר שהועברו לנציג.'),
      liveChatsPanel(),
      h('div', { class: 'toolbar' }, segmented('סינון פניות', filters, state.tickets.filter, (v) => { state.tickets.filter = v; state.focusAfter = '.seg-tabs [aria-pressed="true"]'; render('data'); })),
      liveCount(plural(list.length, 'פנייה אחת', 'פניות')),
      body));
  };

  /* ---------- צ'אט חי: שיחות שהלקוח העביר לנציג מהצ'אט באתר ----------
     השיחה נשמרת בנתוני החנות (store-db, chats). הלקוח רואה כל תשובה מיד בחלון הצ'אט, גם בלשונית אחרת (אירוע storage) */
  const CHAT_STATUS = { waiting: ['warn', 'ממתינה לנציג'], active: ['ok', 'נציג בשיחה'], closed: ['idle', 'הסתיימה'] };
  const CHAT_OPENER = 'שלום, כאן נציג של Shon Electronics. ראיתי את השאלות ששאלתם את העוזר. איך אפשר לעזור?';
  function chatWho(c) { return c.name || (c.customerId && (db.customer(c.customerId) || {}).name) || 'לקוח מהאתר'; }
  function liveChatsPanel() {
    const chats = db.chats();
    const open = chats.filter((c) => c.status !== 'closed');
    const recent = chats.filter((c) => c.status === 'closed').slice(0, 3);
    const rows = open.concat(recent);
    const last = (c) => c.messages[c.messages.length - 1] || {};
    const body = rows.length
      ? table('צ\'אט חי', ['שיחה', 'לקוח', 'הודעה אחרונה', 'עדכון אחרון', 'מצב'], rows.map((c) => h('tr', {},
        td(link(`#/tickets/chat/${encodeURIComponent(c.id)}`, ltr(c.id, 'mono'))),
        td(chatWho(c)),
        td(h('span', { class: 'clip-1', dir: 'auto' }, last(c).text || '—')),
        td(UI.relDay(last(c).at || c.createdAt)),
        td(UI.chip(CHAT_STATUS[c.status][0], CHAT_STATUS[c.status][1])))))
      : h('p', { class: 'muted' }, 'אין כרגע שיחות שהועברו לנציג. כשלקוח לוחץ "נציג אנושי" בצ\'אט של החנות, השיחה מופיעה כאן.');
    return panel('צ\'אט חי מהאתר', body, { count: open.length, cls: 'live-chats' });
  }
  function chatDetail(id) {
    const c = db.chat(id);
    if (!c) { main.append(h('div', { class: 'page' }, pageHead('השיחה לא נמצאה'), empty('אין שיחה עם המזהה הזה', '', link('#/tickets', 'לפניות השירות')))); return; }
    const who = chatWho(c);
    const label = (m) => (m.from === 'customer' ? who : m.from === 'bot' ? 'העוזר האוטומטי' : m.from === 'staff' ? `צוות החנות${m.by && BY_LABEL[m.by] ? ` · ${BY_LABEL[m.by]}` : ''}` : 'המערכת');
    const thread = h('ol', { class: 'thread', 'aria-live': 'polite' }, c.messages.map((m) => h('li', { class: `msg msg-${m.from === 'bot' ? 'assistant' : m.from}` },
      h('p', { class: 'msg-meta' }, h('strong', {}, label(m)), ' · ', h('time', { datetime: m.at }, UI.dateTime(m.at))),
      h('p', { class: 'msg-text', dir: 'auto' }, m.text))));

    const closed = c.status === 'closed';
    const form = h('form', { class: 'reply-form', novalidate: true, 'aria-labelledby': 'chat-reply-title' },
      h('h2', { id: 'chat-reply-title' }, 'תשובה בצ\'אט'),
      UI.field({ id: 'chat-reply', label: 'ההודעה ללקוח', type: 'textarea', rows: 3, help: 'הלקוח רואה את התשובה מיד בחלון הצ\'אט באתר.' }),
      h('div', { class: 'form-row' },
        h('button', { class: 'btn btn-primary', type: 'submit' }, 'שליחה ללקוח'),
        h('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => { const f = form.querySelector('#chat-reply'); f.value = CHAT_OPENER; state.chatDrafts[c.id] = CHAT_OPENER; f.focus(); } } }, 'הודעת פתיחה')));
    const field = form.querySelector('#chat-reply');
    field.value = state.chatDrafts[c.id] || '';
    field.addEventListener('input', () => { state.chatDrafts[c.id] = field.value; });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const res = db.chatSay(c.id, { from: 'staff', text: field.value, by: role() });
      if (!res.ok) { UI.showErrors(form, res.errors || {}, { text: 'chat-reply' }); if (res.error) UI.toast(res.error, { kind: 'bad' }); return; }
      delete state.chatDrafts[c.id];
      state.focusAfter = '#chat-reply';
      render('data');
    });
    const end = () => {
      const res = db.closeChat(c.id, 'staff');
      if (res.ok) { delete state.chatDrafts[c.id]; state.focusAfter = '#chat-status'; render('data'); UI.toast(`השיחה ${c.id} הסתיימה. המשימה סומנה כבוצעה.`); }
    };
    const customer = c.customerId ? db.customer(c.customerId) : null;
    main.append(h('div', { class: 'page' },
      h('nav', { class: 'crumbs', 'aria-label': 'מיקום' }, link('#/tickets', UI.icon('chevron', 'crumb-ico'), 'פניות שירות')),
      h('header', { class: 'page-head' },
        h('div', { class: 'page-title' }, heading(`צ'אט חי עם ${who}`), h('p', { class: 'lede' }, ltr(c.id, 'mono'), ` · נפתחה ${UI.dateTime(c.createdAt)} · ${c.reason}`)),
        h('div', { class: 'page-actions', id: 'chat-status', tabindex: '-1' }, h('span', { class: 'sr-only' }, 'מצב: '), UI.chip(CHAT_STATUS[c.status][0], CHAT_STATUS[c.status][1]))),
      h('div', { class: 'detail' },
        h('div', { class: 'detail-main' },
          panel('השיחה', thread, { count: c.messages.length }),
          closed ? h('p', { class: 'muted' }, 'השיחה הסתיימה. כדי להמשיך, הלקוח יכול לפתוח שיחה חדשה מהצ\'אט באתר.') : h('section', { class: 'panel' }, form)),
        h('div', { class: 'detail-side' },
          panel('לקוח', customer
            ? h('div', { class: 'stack' }, h('p', { class: 'big-name' }, can('customers') ? link(`#/customers/${encodeURIComponent(customer.id)}`, customer.name) : customer.name), contactBlock(`c-${c.id}`, customer))
            : h('p', {}, 'לקוח שלא נכנס לחשבון. אם צריך פרטים, מבקשים אותם בשיחה.')),
          panel('מה קרה לפני ההעברה', h('p', {}, 'ההודעות הראשונות בשיחה הן מה שהלקוח שאל את העוזר האוטומטי, כדי שלא יצטרך לחזור על עצמו.')),
          closed ? null : panel('סיום', h('div', { class: 'action-btns' }, h('button', { type: 'button', class: 'btn btn-ghost btn-sm', on: { click: end } }, 'סיום השיחה')))))));
  }

  function ticketDetail(id) {
    const t = db.tickets().find((x) => x.id === id);
    if (!t) { main.append(h('div', { class: 'page' }, pageHead('הפנייה לא נמצאה'), empty('אין פנייה עם המזהה הזה', '', link('#/tickets', 'לכל הפניות')))); return; }
    const c = db.customer(t.customerId) || { name: '—' };
    const thread = h('ol', { class: 'thread' }, t.messages.map((m) => h('li', { class: `msg msg-${m.from}` },
      h('p', { class: 'msg-meta' }, h('strong', {}, m.from === 'customer' ? c.name : m.from === 'assistant' ? 'עוזר השירות' : 'צוות החנות'), ' · ', h('time', { datetime: m.at }, UI.dateTime(m.at))),
      h('p', { class: 'msg-text' }, m.text))));

    const form = h('form', { class: 'reply-form', novalidate: true, 'aria-labelledby': 'reply-title' },
      h('h2', { id: 'reply-title' }, 'תשובה ללקוח'),
      UI.field({ id: 'reply-text', label: 'ההודעה', type: 'textarea', rows: 4, help: 'התשובה נשמרת בפנייה ומוצגת ללקוח באזור האישי.' }),
      h('div', { class: 'form-row' },
        UI.field({ id: 'reply-status', label: 'מצב הפנייה אחרי התשובה', type: 'select', value: t.status === 'resolved' ? 'resolved' : 'waiting', options: Object.keys(SD.TICKET_STATUS).map((s) => ({ value: s, label: SD.TICKET_STATUS[s].label })) }),
        h('button', { class: 'btn btn-primary', type: 'submit' }, 'שליחת תשובה')));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const res = db.replyTicket(t.id, { from: 'staff', text: form.querySelector('#reply-text').value, status: form.querySelector('#reply-status').value });
      if (!res.ok) { UI.showErrors(form, res.errors || {}, { text: 'reply-text' }); if (res.error) UI.toast(res.error, { kind: 'bad' }); return; }
      state.focusAfter = '#ticket-status';
      render('data');
      UI.toast(`התשובה נשמרה בפנייה ${t.id}`);
    });

    const setStatus = (s) => { const res = db.setTicketStatus(t.id, s); if (res.ok) { state.focusAfter = '#ticket-status'; render('data'); UI.toast(`הפנייה ${t.id}: ${SD.TICKET_STATUS[s].label}`); } };
    main.append(h('div', { class: 'page' },
      h('nav', { class: 'crumbs', 'aria-label': 'מיקום' }, link('#/tickets', UI.icon('chevron', 'crumb-ico'), 'פניות שירות')),
      h('header', { class: 'page-head' },
        h('div', { class: 'page-title' }, heading(t.subject), h('p', { class: 'lede' }, ltr(t.id, 'mono'), ` · ${SD.TICKET_TYPES[t.type]} · נפתחה ${UI.dateTime(t.createdAt)}`)),
        h('div', { class: 'page-actions', id: 'ticket-status', tabindex: '-1' }, h('span', { class: 'sr-only' }, 'מצב: '), UI.chip(TICKET_KIND[t.status], SD.TICKET_STATUS[t.status].label))),
      h('div', { class: 'detail' },
        h('div', { class: 'detail-main' }, panel('שיחה', thread, { count: t.messages.length }), h('section', { class: 'panel' }, form)),
        h('div', { class: 'detail-side' },
          panel('לקוח', h('div', { class: 'stack' }, h('p', { class: 'big-name' }, can('customers') ? link(`#/customers/${encodeURIComponent(c.id)}`, c.name) : c.name), contactBlock(`t-${t.id}`, c))),
          t.orderId ? panel('הזמנה', h('p', {}, orderLink(t.orderId), ' ', (() => { const o = db.order(t.orderId); return o ? UI.orderChip(o.status) : null; })())) : null,
          panel('שינוי מצב', h('div', { class: 'action-btns' }, Object.keys(SD.TICKET_STATUS).filter((s) => s !== t.status).map((s) => h('button', { type: 'button', class: 'btn btn-ghost btn-sm', on: { click: () => setStatus(s) } }, `סימון: ${SD.TICKET_STATUS[s].label}`))))))));
  }

  /* ---------- משימות ---------- */
  function relatedLink(rel) {
    if (!rel) return null;
    if (rel.type === 'order') return orderLink(rel.id);
    if (rel.type === 'ticket') return link(`#/tickets/${encodeURIComponent(rel.id)}`, ltr(rel.id, 'mono'));
    if (rel.type === 'chat') return link(`#/tickets/chat/${encodeURIComponent(rel.id)}`, ltr(rel.id, 'mono'));
    if (rel.type === 'product') return link(`#/products?sku=${encodeURIComponent(rel.id)}`, ltr(rel.id, 'mono'));
    return ltr(rel.id, 'mono');
  }

  function taskItem(x, opts) {
    const t = todayIso();
    const overdue = x.status !== 'done' && x.due < t;
    const dueToday = x.status !== 'done' && x.due === t;
    const bid = `task-${x.id}`;
    const set = (s) => { const res = db.setTaskStatus(x.id, s); if (res.ok) { state.focusAfter = `#${CSS.escape(bid)}`; render('data'); UI.toast(`${x.title}: ${SD.TASK_STATUS[s].label}`); } };
    const btns = x.status === 'open'
      ? [h('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: bid, on: { click: () => set('in_progress') } }, 'התחלה'), h('button', { type: 'button', class: 'btn btn-ghost btn-sm', on: { click: () => set('done') } }, UI.icon('check'), 'סיום')]
      : x.status === 'in_progress'
        ? [h('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: bid, on: { click: () => set('done') } }, UI.icon('check'), 'סיום')]
        : [h('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: bid, on: { click: () => set('open') } }, 'פתיחה מחדש')];
    return h('li', { class: `task${overdue ? ' is-overdue' : ''}${x.status === 'done' ? ' is-done' : ''}` },
      h('div', { class: 'task-main' },
        h('p', { class: 'task-title' }, x.title),
        h('p', { class: 'task-meta' },
          overdue ? UI.chip('bad', 'באיחור') : dueToday ? UI.chip('warn', 'להיום') : null,
          x.priority === 'high' ? UI.chip('warn', SD.PRIORITY.high) : null,
          (opts && opts.compact) ? null : UI.chip(TASK_KIND[x.status], SD.TASK_STATUS[x.status].label),
          h('span', {}, `יעד ${UI.date(x.due)} (${UI.relDay(x.due)})`),
          h('span', {}, roleName(x.role)),
          x.related ? h('span', {}, relatedLink(x.related)) : null)),
      h('div', { class: 'task-actions' }, btns));
  }

  VIEWS.tasks = function () {
    const all = db.tasks();
    const r = role();
    const byRole = (x) => state.tasks.role === 'all' || x.role === state.tasks.role;
    const tabs = Object.keys(SD.TASK_STATUS).map((s) => ({ value: s, label: SD.TASK_STATUS[s].label, count: all.filter((x) => x.status === s && byRole(x)).length }));
    const list = all.filter((x) => x.status === state.tasks.tab && byRole(x))
      .sort((a, b) => a.due.localeCompare(b.due) || (a.priority === 'high' ? -1 : 0) - (b.priority === 'high' ? -1 : 0));
    const roleOptions = [{ value: 'all', label: 'כל התפקידים' }].concat(db.roles().map((ro) => ({ value: ro.id, label: ro.id === r ? `${ro.name} (אני)` : ro.name })));

    const form = h('form', { class: 'add-form', novalidate: true, 'aria-labelledby': 'task-form-title' },
      h('h2', { id: 'task-form-title' }, 'משימה חדשה'),
      h('div', { class: 'form-grid' },
        UI.field({ id: 'task-title', label: 'מה צריך לעשות', wide: true, maxlength: 160 }),
        UI.field({ id: 'task-due', label: 'תאריך יעד', type: 'date', value: todayIso(), dir: 'ltr' }),
        UI.field({ id: 'task-priority', label: 'עדיפות', type: 'select', value: 'normal', options: Object.keys(SD.PRIORITY).map((p) => ({ value: p, label: SD.PRIORITY[p] })) }),
        UI.field({ id: 'task-role', label: 'אחראי/ת', type: 'select', value: r, options: db.roles().map((ro) => ({ value: ro.id, label: ro.name })) })),
      h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, UI.icon('plus'), 'הוספת משימה')));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const due = form.querySelector('#task-due').value;
      if (!/^\d{4}-\d{2}-\d{2}$/u.test(due)) { UI.showErrors(form, { due: 'נא לבחור תאריך' }, { due: 'task-due' }); return; }
      const res = db.addTask({ title: form.querySelector('#task-title').value, due, priority: form.querySelector('#task-priority').value, role: form.querySelector('#task-role').value });
      if (!res.ok) { UI.showErrors(form, res.errors || {}, { title: 'task-title' }); return; }
      state.tasks.tab = 'open';
      state.focusAfter = '#task-title';
      render('data');
      UI.toast('המשימה נוספה');
    });

    main.append(h('div', { class: 'page' },
      pageHead('משימות', 'משימות נפתחות אוטומטית מהזמנות ופניות, ואפשר להוסיף ידנית.'),
      h('div', { class: 'toolbar' },
        segmented('מצב משימה', tabs, state.tasks.tab, (v) => { state.tasks.tab = v; state.focusAfter = '.seg-tabs [aria-pressed="true"]'; render('data'); }),
        h('div', { class: 'toolbar-row' }, selectBox('tasks-role', 'תפקיד', roleOptions, state.tasks.role, (v) => { state.tasks.role = v; state.focusAfter = '#tasks-role'; render('data'); }))),
      liveCount(plural(list.length, 'משימה אחת', 'משימות')),
      list.length ? h('ul', { class: 'task-list' }, list.map((x) => taskItem(x))) : empty('אין משימות כאן', state.tasks.tab === 'open' ? 'אין משימות פתוחות בסינון הזה.' : ''),
      addPanel('tasks', 'הוספת משימה', form)));
  };

  /* ---------- מוצרים ומלאי ---------- */
  /* תנועת מלאי: שדה בטופס, באותו מבנה כמו UI.field (תווית, שדה, עזרה, שגיאה), כדי ש-UI.showErrors יעבוד */
  function fieldWrap(id, label, control, help) {
    const describe = [];
    const wrap = h('div', { class: 'field' }, h('label', { for: id }, label), control);
    if (help) { wrap.append(h('p', { class: 'help', id: `${id}-help` }, help)); describe.push(`${id}-help`); }
    wrap.append(h('p', { class: 'err', id: `${id}-err` }));
    describe.push(`${id}-err`);
    control.setAttribute('aria-describedby', describe.join(' '));
    return wrap;
  }
  function moveWho(m) {
    if (m.reason === 'order' || m.reason === 'order_cancel') return m.ref ? orderLink(m.ref) : BY_LABEL[m.by] || '—';
    return BY_LABEL[m.by] || roleName(m.by);
  }

  VIEWS.products = function () {
    if (state.query.has('low')) state.products.low = true;
    const focusSku = state.query.get('sku');
    if (state.query.toString()) history.replaceState(null, '', '#/products');
    state.query = new URLSearchParams();
    const P = state.products;
    const M = P.move;
    const all = db.products();
    const bySku = Object.fromEntries(all.map((p) => [p.sku, p]));
    const reasons = db.stockReasons();
    const pname = (p) => `${p.brand} ${p.model}`;
    if (focusSku && bySku[focusSku]) M.sku = focusSku;
    const cats = [{ value: '', label: 'כל הקטגוריות' }].concat(db.categories().map((c) => ({ value: c.id, label: c.name })));
    const list = all.filter((p) => (!P.category || p.category === P.category) && (!P.low || (!p.preorder && p.stock <= 3)));
    const stockChip = (p) => (p.stock === 0 && p.preorder ? UI.chip('warn', 'הזמנה מוקדמת') : p.stock === 0 ? UI.chip('bad', 'אזל') : p.stock <= 3 ? UI.chip('warn', 'מלאי נמוך') : UI.chip('ok', 'במלאי'));

    /* 1. טופס תנועת מלאי */
    const skuSel = h('select', { id: 'mv-sku', name: 'sku', required: true },
      h('option', { value: '' }, 'בחירת מוצר…'),
      all.map((p) => h('option', { value: p.sku, selected: p.sku === M.sku }, `${pname(p)} · במלאי ${p.stock}`)));
    const group = (label, sign) => h('optgroup', { label }, Object.keys(reasons).filter((k) => reasons[k].manual && reasons[k].sign === sign)
      .map((k) => h('option', { value: k, selected: k === M.reason }, reasons[k].label)));
    const reasonSel = h('select', { id: 'mv-reason', name: 'reason', required: true },
      h('option', { value: '' }, 'בחירת סוג תנועה…'), group('נכנס למלאי', 1), group('יוצא מהמלאי', -1), group('ספירה', 0));
    const qtyInput = h('input', { id: 'mv-qty', name: 'qty', type: 'number', min: 0, max: 9999, step: 1, inputmode: 'numeric', dir: 'ltr', value: M.qty, required: true });
    const qtyField = fieldWrap('mv-qty', 'כמות', qtyInput);
    const noteInput = h('input', { id: 'mv-note', name: 'note', type: 'text', maxlength: 200, autocomplete: 'off', value: M.note });
    const preview = h('p', { class: 'move-preview', role: 'status', 'aria-live': 'polite' });
    const sync = () => {
      M.sku = skuSel.value; M.reason = reasonSel.value; M.qty = qtyInput.value; M.note = noteInput.value;
      const r = reasons[M.reason];
      qtyField.querySelector('label').textContent = r && r.sign === 0 ? 'המלאי שנספר בפועל' : 'כמות';
      const p = bySku[M.sku];
      const n = Number(M.qty);
      if (!p) { preview.textContent = ''; return; }
      if (!r || M.qty === '' || !Number.isInteger(n)) { preview.textContent = `במלאי עכשיו: ${UI.num(p.stock)}`; return; }
      const after = r.sign === 0 ? n : p.stock + r.sign * n;
      preview.textContent = after < 0 ? `במלאי עכשיו: ${UI.num(p.stock)}. אי אפשר להוציא יותר ממה שיש` : `במלאי עכשיו: ${UI.num(p.stock)}. אחרי השמירה: ${UI.num(after)}`;
    };
    [skuSel, reasonSel, qtyInput, noteInput].forEach((c) => { c.addEventListener('input', sync); c.addEventListener('change', sync); });
    const moveForm = h('form', { class: 'stack', novalidate: true, id: 'move-form' },
      h('div', { class: 'form-grid move-grid' },
        fieldWrap('mv-sku', 'מוצר', skuSel),
        fieldWrap('mv-reason', 'סוג תנועה', reasonSel),
        qtyField,
        fieldWrap('mv-note', 'הערה', noteInput, 'לאן או למה: שם הסניף, מספר תעודה, הספק או מה קרה')),
      preview,
      h('div', { class: 'btn-row' }, h('button', { type: 'submit', class: 'btn btn-primary', id: 'mv-save' }, 'שמירת התנועה')));
    moveForm.addEventListener('submit', (e) => {
      e.preventDefault();
      sync();
      const errs = {};
      if (!M.sku) errs.sku = 'נא לבחור מוצר';
      if (!M.reason) errs.reason = 'נא לבחור סוג תנועה';
      if (M.qty === '') errs.qty = 'נא לכתוב כמות';
      const map = { sku: 'mv-sku', reason: 'mv-reason', qty: 'mv-qty', note: 'mv-note' };
      if (UI.showErrors(moveForm, errs, map)) return;
      const res = db.moveStock(M.sku, { reason: M.reason, qty: Number(M.qty), note: M.note, by: role() });
      if (!res.ok) { UI.showErrors(moveForm, res.errors || { qty: res.error || 'השמירה נכשלה' }, map); return; }
      const p = bySku[M.sku];
      if (res.unchanged) UI.toast(`המלאי של ${pname(p)} כבר עומד על ${UI.num(res.stock)}. לא נרשמה תנועה`);
      else UI.toast(`${reasons[M.reason].label}: ${pname(p)}, ${UI.num(res.move.before)} ← ${UI.num(res.move.after)}`);
      M.qty = ''; M.note = '';
      state.focusAfter = '#mv-reason';
      render('data');
    });
    sync();

    /* 2. טבלת המוצרים */
    const rows = list.map((p) => h('tr', { class: focusSku === p.sku ? 'is-target' : null },
      td(UI.productMedia(p, { size: 'thumb' }), 'thumb-cell'),
      td(h('span', {}, ltr(pname(p)), h('span', { class: 'sub' }, ltr(p.sku, 'mono')))),
      td(catName(p.category)),
      td(UI.money(p.price), 'end num'),
      td(UI.num(p.stock), 'end num'),
      td(stockChip(p)),
      td(h('button', { type: 'button', class: 'btn btn-ghost btn-sm', on: { click: () => { M.sku = p.sku; state.focusAfter = '#mv-reason'; render('data'); } } },
        'תנועת מלאי', h('span', { class: 'sr-only' }, ` ל-${p.model}`)))));

    /* 3. תנועות אחרונות */
    const moves = db.stockMoves(P.movesSku || undefined).slice(0, 40);
    const movesSel = selectBox('mv-filter', 'מוצר', [{ value: '', label: 'כל המוצרים' }].concat(all.map((p) => ({ value: p.sku, label: pname(p) }))), P.movesSku, (v) => { P.movesSku = v; state.focusAfter = '#mv-filter'; render('data'); });
    const moveRows = moves.map((m) => {
      const p = bySku[m.sku];
      const d = Number(m.delta) || 0;
      return h('tr', {},
        td(UI.dateTime(m.at)),
        td(p ? ltr(pname(p)) : ltr(m.sku, 'mono')),
        td((reasons[m.reason] || {}).label || m.reason),
        td(h('span', { class: `delta ${d > 0 ? 'delta-in' : d < 0 ? 'delta-out' : ''}`, dir: 'ltr' }, d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : '0'), 'end num'),
        td(h('span', { dir: 'ltr', class: 'num' }, `${m.before} → ${m.after}`)),
        td(m.note || '—'),
        td(moveWho(m)));
    });

    main.append(h('div', { class: 'page' },
      pageHead('מוצרים ומלאי', 'כל שינוי במלאי נרשם עם סיבה: קבלה מספק, העברה בין סניפים, תיקון, פגום, החזרה לספק או ספירה. הזמנות מהאתר וביטולים נרשמים לבד.'),
      panel('תנועת מלאי', moveForm),
      h('div', { class: 'toolbar' }, h('div', { class: 'toolbar-row' },
        selectBox('products-cat', 'קטגוריה', cats, P.category, (v) => { P.category = v; state.focusAfter = '#products-cat'; render('data'); }),
        h('label', { class: 'check inline-check' }, (() => { const cb = h('input', { type: 'checkbox', id: 'products-low', checked: P.low }); cb.addEventListener('change', () => { P.low = cb.checked; state.focusAfter = '#products-low'; render('data'); }); return cb; })(), 'רק מלאי נמוך ואזל'))),
      liveCount(`${UI.num(list.length)} מוצרים`),
      list.length ? table('מוצרים ומלאי', [{ label: 'תמונה', sr: true }, 'דגם', 'קטגוריה', { label: 'מחיר', end: true }, { label: 'מלאי', end: true }, 'מצב', { label: 'פעולה', sr: true }], rows, { cls: 'products-table' }) : empty('אין מוצרים בסינון הזה', ''),
      panel('תנועות מלאי אחרונות', h('div', { class: 'stack' },
        h('div', { class: 'toolbar-row' }, movesSel),
        moves.length
          ? table('תנועות מלאי אחרונות', ['מתי', 'מוצר', 'סוג', { label: 'שינוי', end: true }, 'לפני ← אחרי', 'הערה', 'מי או הזמנה'], moveRows)
          : h('p', { class: 'hint' }, 'עוד אין תנועות. כל תנועה שתשמרו, וכל הזמנה מהאתר, יופיעו כאן.')), { count: moves.length })));
    if (focusSku) setTimeout(() => { const el = document.getElementById('mv-reason'); if (el) el.focus(); }, 0);
  };

  /* ---------- תיק תמונות ---------- */
  /* לכל מוצר: איך הוא נראה היום בחנות, אילו צילומים צריך, ומאיפה אפשר להביא. הבחירות נשמרות ב-store-db */
  const KIND_NAME = {
    laptop: 'מחשב נייד', phone: 'סמארטפון', foldable: 'סמארטפון מתקפל', headphones: 'אוזניות קשת', earbuds: 'אוזניות אלחוטיות',
    soundbar: 'מקרן קול', console: 'קונסולה', handheld: 'קונסולה ניידת', mouse: 'עכבר', monitor: 'מסך מחשב', tv: 'טלוויזיה',
    camera: 'מצלמה', drone: 'רחפן', gimbal: 'מצלמת כיס', watch: 'שעון חכם', 'watch-round': 'שעון חכם עגול', keyboard: 'מקלדת',
  };
  const DISPLAY_NAME = { auto: 'תמונה כשיש, אחרת איור', art: 'תמיד איור' };
  const IMAGE_FROM = { ai: 'נוצרה ב-AI, להמחשה', similar: 'דגם דומה, להמחשה', photo: 'צילום המוצר' };

  /* CSV לאקסל: BOM לעברית, מרכאות לכל תא, ותא שמתחיל ב-= + - @ מקבל גרש כדי שלא ירוץ כנוסחה */
  function csvCell(value) {
    let s = String(value === null || value === undefined ? '' : value);
    if (/^[=+\-@]/u.test(s)) s = `'${s}`;
    return `"${s.replace(/"/gu, '""')}"`;
  }
  function mediaCsv() {
    const plan = db.mediaPlan();
    const choices = db.mediaChoices();
    const srcName = (id) => (plan.sources.find((s) => s.id === id) || {}).name || '';
    const head = ['מק"ט', 'מותג', 'דגם', 'קטגוריה', 'סוג', 'תמונה נוכחית', 'מקור מועדף', 'הערה', 'מה מציגים בחנות', 'צילומים נדרשים', 'שם הקובץ'];
    const rows = db.products().map((p) => {
      const c = choices[p.sku] || {};
      return [p.sku, p.brand, p.model, catName(p.category), KIND_NAME[p.kind] || p.kind, IMAGE_FROM[db.imageSource(p.sku)] || 'אין, מוצג איור',
        srcName(c.source) || 'לא נבחר', c.note || '', DISPLAY_NAME[c.display || 'auto'], (plan.shots[p.kind] || []).join(' | '), `${p.sku}.webp`];
    });
    return `﻿${[head].concat(rows).map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }
  function downloadMediaCsv() {
    const url = URL.createObjectURL(new Blob([mediaCsv()], { type: 'text/csv;charset=utf-8' }));
    const a = h('a', { href: url, download: `shon-electronics-images-${todayIso()}.csv`, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    UI.toast('רשימת התמונות ירדה כקובץ CSV');
  }

  VIEWS.media = function () {
    const plan = db.mediaPlan();
    const choices = db.mediaChoices();
    const all = db.products();
    const icons = window.SEIcons ? window.SEIcons.kinds : [];
    const hasSource = (p) => !!(choices[p.sku] || {}).source;
    const withArt = all.filter((p) => icons.includes(p.kind)).length;
    const withPhoto = all.filter((p) => db.hasPhoto(p.sku)).length;
    const withAi = all.filter((p) => db.imageSource(p.sku) === 'ai').length;
    const picked = all.filter(hasSource).length;
    const cats = [{ value: '', label: 'כל הקטגוריות' }].concat(db.categories().map((c) => ({ value: c.id, label: c.name })));
    const list = all.filter((p) => (!state.media.category || p.category === state.media.category)
      && (state.media.filter !== 'open' || !hasSource(p)) && (state.media.filter !== 'picked' || hasSource(p)));

    const kpi = (label, value, context, kind) => h('li', { class: `kpi${kind ? ` kpi-${kind}` : ''}` },
      h('p', { class: 'kpi-label' }, label), h('p', { class: 'kpi-value num' }, value), h('p', { class: 'kpi-context' }, context));
    const kpis = h('ul', { class: 'kpis kpis-4', 'aria-label': 'מצב התמונות' },
      kpi('מוצרים בחנות', UI.num(all.length), 'כל המוצרים בקטלוג'),
      kpi('עם איור קו', UI.num(withArt), withPhoto ? 'מוצג כשאין תמונה, או כשבוחרים "תמיד איור"' : 'מוכן ומוצג בחנות עכשיו'),
      kpi('עם תמונה', UI.num(withPhoto), withPhoto ? (withAi ? `${UI.num(withAi)} נוצרו ב-AI ומסומנות "להמחשה"` : 'צילומים בתיקיית המוצרים') : 'עוד אין תמונות', withPhoto ? null : 'warn'),
      kpi('נבחר מקור', UI.num(picked), `מתוך ${UI.num(all.length)} מוצרים`));

    const card = (p) => {
      const c = choices[p.sku] || {};
      const key = p.sku;
      const name = `${p.brand} ${p.model}`;
      const save = (patch, focusSel) => {
        const res = db.setMediaChoice(p.sku, patch);
        if (!res.ok) { UI.toast(res.error, { kind: 'bad' }); return; }
        state.focusAfter = focusSel;
        render('data');
        UI.toast(`נשמר: ${name}`);
      };
      const srcId = `src-${key}`;
      const srcSel = h('select', { id: srcId, 'aria-describedby': `${srcId}-help` });
      [{ id: '', name: 'עוד לא נבחר' }].concat(plan.sources).forEach((s) => srcSel.append(h('option', { value: s.id, selected: (c.source || '') === s.id }, s.name)));
      srcSel.addEventListener('change', () => save({ source: srcSel.value }, `#${CSS.escape(srcId)}`));
      const hint = (plan.sources.find((s) => s.id === c.source) || {}).hint || 'בוחרים מאיפה להביא את הצילום. ההורדה עצמה רק אחרי אישור הרשימה.';
      const noteId = `note-${key}`;
      const note = h('input', { id: noteId, type: 'text', value: c.note || '', maxlength: 200, dir: 'auto', autocomplete: 'off', placeholder: 'למשל: שם החנות, צבע, זווית' });
      // ההערה נשמרת ביציאה מהשדה. מחכים שהפוקוס יעבור, כדי שהציור מחדש ישאיר אותו איפה שהמשתמש הגיע (Tab או לחיצה)
      note.addEventListener('change', () => setTimeout(() => save({ note: note.value }, null), 0));
      const disp = h('fieldset', { class: 'field mcard-display' }, h('legend', {}, 'מה מציגים בחנות'),
        ['auto', 'art'].map((v) => {
          const rid = `disp-${key}-${v}`;
          const radio = h('input', { type: 'radio', id: rid, name: `disp-${key}`, value: v, checked: (c.display || 'auto') === v });
          radio.addEventListener('change', () => { if (radio.checked) save({ display: v }, `#${CSS.escape(rid)}`); });
          return h('label', { class: 'check', for: rid }, radio, DISPLAY_NAME[v]);
        }));
      return h('li', { class: 'mcard' },
        h('div', { class: 'mcard-media', 'aria-hidden': 'true' }, UI.productMedia(p)),
        h('div', { class: 'mcard-body' },
          h('h2', { class: 'mcard-title' }, ltr(name), h('span', { class: 'sub' }, ltr(p.sku, 'mono'), ` · ${catName(p.category)} · ${KIND_NAME[p.kind] || p.kind}`)),
          h('p', { class: 'mcard-chips' },
            icons.includes(p.kind) ? UI.chip('ok', 'איור: מוכן') : UI.chip('bad', 'איור: חסר'),
            !db.hasPhoto(p.sku) ? UI.chip('warn', 'תמונה: חסרה') : db.imageSource(p.sku) === 'photo' ? UI.chip('ok', 'תמונה: צילום') : UI.chip('info', 'תמונה: AI, להמחשה')),
          h('div', { class: 'stack-sm' }, h('h3', {}, 'צילומים נדרשים'), h('ol', { class: 'shot-list' }, (plan.shots[p.kind] || []).map((s) => h('li', {}, s)))),
          h('dl', { class: 'kv' },
            h('dt', {}, 'תמונה נוכחית'), h('dd', {}, IMAGE_FROM[db.imageSource(p.sku)] || 'אין, מוצג איור'),
            h('dt', {}, 'שם הקובץ'), h('dd', {}, ltr(`${p.sku}.webp`, 'mono')),
            h('dt', {}, 'לחיפוש'), h('dd', {}, ltr(name))),
          h('div', { class: 'field' }, h('label', { for: srcId }, 'מקור מועדף לצילום'), srcSel, h('p', { class: 'help', id: `${srcId}-help` }, hint)),
          h('div', { class: 'field' }, h('label', { for: noteId }, 'הערה', h('span', { class: 'opt' }, ' (לא חובה)')), note),
          disp));
    };

    const csvBtn = h('button', { type: 'button', class: 'btn btn-ghost', id: 'media-csv', on: { click: downloadMediaCsv } }, 'הורדת הרשימה (CSV)');
    main.append(h('div', { class: 'page' },
      pageHead('תיק תמונות', 'לכל מוצר: איך הוא נראה היום בחנות, אילו צילומים צריך, ומאיפה אפשר להביא אותם. בוחרים מקור, ומקבלים רשימה מסודרת להורדה.', csvBtn),
      kpis,
      panel('איך מכינים תמונה', h('div', { class: 'stack' },
        h('p', {}, h('strong', {}, 'פורמט: '), ltr(plan.file), `, ${plan.format}, בתיקייה `, ltr(plan.folder, 'mono'), '.'),
        h('p', {}, h('strong', {}, 'זכויות: '), plan.rights),
        plan.ai ? h('p', {}, h('strong', {}, 'תמונות AI: '), plan.ai) : null,
        h('p', { class: 'hint' }, '"תמיד איור" משפיע על החנות מיד. תמונה חדשה מופיעה אחרי שהקובץ נוסף לתיקייה ולרשימת התמונות.'))),
      h('div', { class: 'toolbar' }, h('div', { class: 'toolbar-row' },
        selectBox('media-cat', 'קטגוריה', cats, state.media.category, (v) => { state.media.category = v; state.focusAfter = '#media-cat'; render('data'); }),
        segmented('סינון לפי מקור', [
          { value: '', label: 'הכול', count: all.length },
          { value: 'open', label: 'בלי מקור', count: all.length - picked },
          { value: 'picked', label: 'נבחר מקור', count: picked },
        ], state.media.filter, (v) => { state.media.filter = v; state.focusAfter = '.seg-tabs [aria-pressed="true"]'; render('data'); }))),
      liveCount(`${UI.num(list.length)} מוצרים`),
      list.length ? h('ul', { class: 'mcards', 'aria-label': 'מוצרים ותמונות' }, list.map(card)) : empty('אין מוצרים בסינון הזה', '')));
  };

  /* ---------- יומן אוטומציות ---------- */
  VIEWS.automations = function () {
    const all = db.automations();
    const flows = [{ value: '', label: 'כל התהליכים' }].concat(Object.keys(SD.FLOWS).map((f) => ({ value: f, label: SD.FLOWS[f] })));
    const sts = [{ value: '', label: 'כל המצבים' }].concat(Object.keys(AUT_STATUS).map((s) => ({ value: s, label: AUT_STATUS[s][1] })));
    const list = all.filter((a) => (!state.automations.flow || a.flow === state.automations.flow) && (!state.automations.status || a.status === state.automations.status));
    const attention = all.filter((a) => a.status !== 'ok').length;
    const refCell = (ref) => {
      if (!ref) return '—';
      if (/^SE-\d+$/u.test(ref)) return db.order(ref) ? orderLink(ref) : ltr(ref, 'mono');
      if (/^T-\d+$/u.test(ref)) return link(`#/tickets/${encodeURIComponent(ref)}`, ltr(ref, 'mono'));
      if (ref.includes('@')) return ltr(UI.maskEmail(ref));
      return ltr(ref, 'mono');
    };
    main.append(h('div', { class: 'page' },
      pageHead('יומן אוטומציות', `מה המערכת עשתה לבד: קליטת הזמנות ולידים, מסמכי מס, סוכני המכירות והשירות, וטיפול בתקלות. ${attention ? `${UI.num(attention)} אירועים דורשים תשומת לב.` : ''}`),
      h('div', { class: 'toolbar' }, h('div', { class: 'toolbar-row' },
        selectBox('aut-flow', 'תהליך', flows, state.automations.flow, (v) => { state.automations.flow = v; state.focusAfter = '#aut-flow'; render('data'); }),
        selectBox('aut-status', 'מצב', sts, state.automations.status, (v) => { state.automations.status = v; state.focusAfter = '#aut-status'; render('data'); }))),
      liveCount(`${UI.num(list.length)} אירועים`),
      list.length ? table('יומן אוטומציות', ['זמן', 'תהליך', 'מצב', 'מה קרה', 'הפניה'], list.map((a) => h('tr', {},
        td(h('time', { datetime: a.at }, UI.dateTime(a.at)), 'nowrap'),
        td(SD.FLOWS[a.flow] || a.flow),
        td(autChip(a.status)),
        td(a.text),
        td(refCell(a.ref))))) : empty('אין אירועים בסינון הזה', '')));
  };

  /* ---------- חיבור ל-n8n (WF13) ----------
     כתובת (localStorage) וקוד צוות (sessionStorage בלבד), בדיקת חיבור, לוח בקרה חי מ-Airtable, רשימות ופעולות.
     כל הודעת "בוצע" כאן מגיעה מתשובה אמיתית של WF13. בלי חיבור: המסך מסביר, ושאר המערכת ממשיכה במצב הדגמה */
  const AT_ORDER = { New: 'חדשה', Paid: 'שולמה', Shipped: 'נשלחה', Delivered: 'נמסרה', Cancelled: 'בוטלה', Refunded: 'זוכתה' };
  const AT_TASK = { Open: 'פתוחה', InProgress: 'בטיפול', Done: 'בוצעה' };
  const AT_TYPE = { Sales: 'מכירות', Service: 'שירות', Ops: 'תפעול' };
  const AT_DOC = { TaxInvoice: 'חשבונית מס', TaxInvoiceReceipt: 'חשבונית מס/קבלה', Receipt: 'קבלה' };
  const AT_INV = { Draft: 'טיוטה', Queued: 'בתור להפקה', Processing: 'בהפקה', Issued: 'הופק', Rejected: 'נדחה', Error: 'שגיאה' };
  const AT_TABLES = { Orders: 'הזמנות', Invoices: 'מסמכים', Leads: 'לידים', Tasks: 'משימות', Customers: 'לקוחות', Products: 'מוצרים', ErrorLog: 'יומן תקלות' };
  // מעבר סטטוס ב-Airtable ← הפעולה המקבילה בחזית, כדי להחיל את אותן הרשאות תפקיד (ACTION_ROLES)
  const AT_ACTION = { Paid: 'paid', Shipped: 'shipped', Delivered: 'delivered', Cancelled: 'cancelled', Refunded: 'refunded' };

  function n8nMsg(key) {
    const m = state.n8n.msg[key];
    return h('p', { class: `api-result${m ? ` api-${m.kind}` : ''}`, id: `n8n-msg-${key}`, role: 'status', tabindex: '-1' }, m ? m.text : '');
  }
  function setMsg(key, kind, textValue) { state.n8n.msg[key] = { kind, text: textValue }; }
  /* טיוטת טופס נשמרת בזיכרון, כי עדכון נתונים מצייר את המסך מחדש */
  function keepDraft(form, key) {
    const d = state.n8n.drafts[key] || {};
    form.querySelectorAll('input[name],select[name],textarea[name]').forEach((c) => {
      if (c.type === 'password') return;
      if (d[c.name] !== undefined) c.value = d[c.name];
      c.addEventListener('input', () => { (state.n8n.drafts[key] = state.n8n.drafts[key] || {})[c.name] = c.value; });
      c.addEventListener('change', () => { (state.n8n.drafts[key] = state.n8n.drafts[key] || {})[c.name] = c.value; });
    });
    return form;
  }
  function busyBtn(btn, on) { btn.disabled = on; if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy'); }
  function failText(r) { return r.status === 'no_staff_key' ? 'צריך קודם לשמור קוד צוות בלשונית הזאת.' : (r.message || 'הפעולה נכשלה'); }
  function cellValue(field, v) {
    if (v === null || v === undefined || v === '') return '—';
    if (Array.isArray(v)) return v.join(', ');
    if (typeof v === 'object') return '…';
    if (field === 'Email') return ltr(UI.maskEmail(String(v)));
    if (field === 'Phone') return ltr(UI.maskPhone(String(v)));
    if (field === 'PdfUrl') return /^https:\/\//u.test(String(v)) ? h('a', { href: String(v), target: '_blank', rel: 'noopener noreferrer' }, 'פתיחת ה-PDF') : '—';
    if (/Id$|^id$/u.test(field)) return ltr(String(v), 'mono');
    if (field === 'Status' && AT_ORDER[v]) return AT_ORDER[v];
    if (field === 'Status' && AT_TASK[v]) return AT_TASK[v];
    if (field === 'Type' && AT_TYPE[v]) return AT_TYPE[v];
    if (field === 'DocType' && AT_DOC[v]) return AT_DOC[v];
    if (field === 'Status' && AT_INV[v]) return AT_INV[v];
    const s = String(v);
    return s.length > 90 ? `${s.slice(0, 89)}…` : s;
  }

  async function n8nDashboard(btnId) {
    const r = await api.staffCall('dashboard');
    if (r.ok) { state.n8n.dash = r; state.n8n.dashAt = new Date().toISOString(); state.dashLive = { status: 'done', error: '' }; setMsg('check', 'ok', `מחובר. הנתונים נטענו מהשרת (${UI.dateTime(state.n8n.dashAt)}).`); } else setMsg('check', 'bad', failText(r));
    state.focusAfter = btnId ? `#${btnId}` : null;
    render('data');
  }
  async function n8nTaskDone(recordId, msgKey) {
    const r = await api.staffCall('task.update', { recordId, status: 'Done' });
    setMsg(msgKey, r.ok ? 'ok' : 'bad', r.ok ? 'המשימה סומנה כבוצעה.' : failText(r));
    if (r.ok) {
      if (state.n8n.dash) { const d = await api.staffCall('dashboard'); if (d.ok) state.n8n.dash = d; }
      if (state.n8n.list && state.n8n.list.table === 'Tasks') { const l = await api.staffCall('list', listPayload()); if (l.ok) state.n8n.list = l; }
    }
    // הכפתור נעלם אחרי הצלחה, ולכן הפוקוס עובר לשורת התוצאה
    state.focusAfter = `#n8n-msg-${msgKey}`;
    render('data');
  }
  function taskDoneBtn(t, prefix, msgKey) {
    if (t.status === 'Done' || t.Status === 'Done') return '—';
    const id = `${prefix}-${t.id}`;
    const b = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', id }, 'סימון כבוצעה');
    b.addEventListener('click', () => { busyBtn(b, true); n8nTaskDone(t.id, msgKey); });
    return b;
  }
  function listPayload() {
    const s = state.n8n;
    const p = { table: s.table, limit: Number(s.limit) || 50 };
    if (s.table === 'Tasks' && s.type) p.type = s.type;
    return p;
  }

  VIEWS.n8n = function () {
    const S = state.n8n;
    if (!api) {
      main.append(h('div', { class: 'page' }, pageHead('חיבור לשרת'), empty('רכיב החיבור לא נטען', 'רענן את העמוד. אם זה חוזר, פנה למנהל המערכת.')));
      return;
    }
    const st = api.status();
    const r = role();

    /* 1. כתובת */
    const urlForm = h('form', { class: 'stack', novalidate: true },
      UI.field({ id: 'n8n-url', name: 'url', label: 'כתובת השרת', type: 'url', dir: 'ltr', inputmode: 'url', maxlength: 200, value: st.baseUrl || '',
        placeholder: 'https://…/webhook', help: 'הכתובת שקיבלת ממנהל המערכת. נשמרת בדפדפן הזה בלבד.' }),
      h('div', { class: 'btn-row' },
        h('button', { type: 'submit', class: 'btn btn-primary', id: 'n8n-url-save' }, 'שמירת הכתובת'),
        st.configured ? h('button', { type: 'button', class: 'btn btn-ghost', id: 'n8n-url-clear', on: { click: () => { api.clearBaseUrl(); S.dash = null; S.list = null; S.msg = {}; state.focusAfter = '#n8n-url'; render('data'); UI.toast('החיבור נותק. המערכת במצב הדגמה'); } } }, 'ניתוק') : null));
    urlForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const res = api.setBaseUrl(urlForm.querySelector('#n8n-url').value);
      if (!res.ok) { UI.showErrors(urlForm, { url: res.message }, { url: 'n8n-url' }); return; }
      S.dash = null; S.list = null; S.msg = {};
      state.focusAfter = api.hasStaffKey() ? '#n8n-check' : '#n8n-key';
      render('data');
      UI.toast('הכתובת נשמרה');
    });

    /* 2. קוד צוות: אף פעם לא מוצג בחזרה, ונמחק כשסוגרים את הלשונית */
    const keyForm = h('form', { class: 'stack', novalidate: true },
      UI.passwordField({ id: 'n8n-key', name: 'key', label: 'קוד צוות', autocomplete: 'off', help: 'הקוד שקיבלת ממנהל המערכת. נשמר רק בלשונית הזאת.' }),
      h('p', { class: 'hint' }, st.hasStaffKey ? 'יש קוד צוות שמור ללשונית הזאת.' : 'אין קוד צוות בלשונית הזאת.'),
      h('div', { class: 'btn-row' },
        h('button', { type: 'submit', class: 'btn btn-primary', id: 'n8n-key-save' }, 'שמירה ללשונית הזאת'),
        st.hasStaffKey ? h('button', { type: 'button', class: 'btn btn-ghost', id: 'n8n-key-clear', on: { click: () => { api.clearStaffKey(); S.dash = null; S.list = null; state.focusAfter = '#n8n-key'; render('data'); UI.toast('קוד הצוות נמחק מהלשונית'); } } }, 'מחיקת הקוד') : null));
    keyForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = keyForm.querySelector('#n8n-key');
      const res = api.setStaffKey(input.value);
      input.value = '';
      if (!res.ok) { UI.showErrors(keyForm, { key: res.message }, { key: 'n8n-key' }); return; }
      state.focusAfter = st.configured ? '#n8n-check' : '#n8n-url';
      render('data');
      UI.toast('קוד הצוות נשמר ללשונית הזאת');
    });

    /* 3. בדיקה ולוח בקרה חי */
    const ready = st.configured && st.hasStaffKey;
    const checkBtn = h('button', { type: 'button', class: 'btn btn-primary', id: 'n8n-check', disabled: !ready }, UI.icon('bolt'), S.dash ? 'רענון לוח הבקרה' : 'בדיקת חיבור וטעינת לוח הבקרה');
    checkBtn.addEventListener('click', () => { busyBtn(checkBtn, true); setMsg('check', 'idle', 'בודקים את החיבור…'); n8nDashboard('n8n-check'); });
    let dashBody = null;
    if (S.dash) {
      const d = S.dash;
      const kpi = (label, value, context, kind) => h('li', { class: `kpi${kind ? ` kpi-${kind}` : ''}` }, h('p', { class: 'kpi-label' }, label), h('p', { class: 'kpi-value num' }, value), context ? h('p', { class: 'kpi-context' }, context) : null);
      const counts = (obj, labels) => h('ul', { class: 'api-counts', role: 'list' }, Object.keys(obj || {}).length
        ? Object.keys(obj).map((k) => h('li', {}, h('span', {}, labels && labels[k] ? labels[k] : k), h('strong', { class: 'num' }, UI.num(obj[k]))))
        : h('li', {}, 'אין נתונים'));
      const items = (d.tasksToday && d.tasksToday.items) || [];
      dashBody = h('div', { class: 'stack' },
        h('ul', { class: 'kpis kpis-4', 'aria-label': 'מדדים מהשרת' },
          kpi('הכנסות החודש', UI.money(d.revenueMonth ? d.revenueMonth.total : 0), d.revenueMonth ? `${UI.num(d.revenueMonth.documents)} מסמכים שהופקו` : ''),
          kpi('מסמכים שלא שולמו', UI.num(d.invoices ? d.invoices.unpaid.count : 0), d.invoices ? UI.money(d.invoices.unpaid.total) : '', d.invoices && d.invoices.unpaid.count ? 'warn' : null),
          kpi('פניות שירות פתוחות', UI.num(d.serviceOpen || 0), 'משימות מסוג שירות', d.serviceOpen ? 'warn' : null),
          kpi('משימות להיום', UI.num(d.tasksToday ? d.tasksToday.count : 0), 'פתוחות, עד היום')),
        h('div', { class: 'api-split' },
          h('div', {}, h('h3', {}, 'הזמנות לפי מצב'), counts(d.ordersByStatus, AT_ORDER)),
          h('div', {}, h('h3', {}, 'לידים לפי מצב'), counts(d.leadsByStatus, LC && LC.STATUS_LABELS_HE)),
          h('div', {}, h('h3', {}, 'מסמכים'), counts({ 'בבדיקה': d.invoices ? d.invoices.inProgress : 0, 'נדחו': d.invoices ? d.invoices.rejected : 0 }))),
        items.length ? table('משימות להיום', ['משימה', 'סוג', 'תאריך יעד', 'עדיפות', 'מצב', { label: 'פעולה', sr: true }], items.map((t) => h('tr', {},
          td(t.title), td(AT_TYPE[t.type] || t.type), td(ltr(t.due || '—')), td(t.priority || '—'), td(AT_TASK[t.status] || t.status || '—'), td(taskDoneBtn(t, 'n8n-dt', 'task'))))) : h('p', { class: 'hint' }, 'אין משימות פתוחות להיום.'),
        n8nMsg('task'));
    }

    /* 4. רשימות */
    const tableSel = selectBox('n8n-table', 'טבלה', Object.keys(AT_TABLES).map((k) => ({ value: k, label: AT_TABLES[k] })), S.table, (v) => { S.table = v; if (v !== 'Tasks') S.type = ''; state.focusAfter = '#n8n-table'; render('data'); });
    const typeSel = S.table === 'Tasks' ? selectBox('n8n-type', 'סוג משימה', [{ value: '', label: 'כל הסוגים' }].concat(Object.keys(AT_TYPE).map((k) => ({ value: k, label: AT_TYPE[k] }))), S.type, (v) => { S.type = v; }) : null;
    const limitSel = selectBox('n8n-limit', 'כמה שורות', ['25', '50', '100'].map((v) => ({ value: v, label: v })), S.limit, (v) => { S.limit = v; });
    const loadBtn = h('button', { type: 'button', class: 'btn btn-ghost', id: 'n8n-load', disabled: !ready }, 'טעינה');
    loadBtn.addEventListener('click', async () => {
      busyBtn(loadBtn, true);
      const res = await api.staffCall('list', listPayload());
      if (res.ok) { S.list = res; setMsg('list', 'ok', `נטענו ${UI.num(res.count)} מתוך ${UI.num(res.total)} רשומות.`); } else { S.list = null; setMsg('list', 'bad', failText(res)); }
      state.focusAfter = '#n8n-load';
      render('data');
    });
    let listBody = null;
    if (S.list && Array.isArray(S.list.rows)) {
      const L = S.list;
      const fields = (L.fields || []).filter((f) => f !== 'Notes' && f !== 'Lines');
      const isTasks = L.table === 'Tasks';
      listBody = L.rows.length
        ? table(`${AT_TABLES[L.table] || L.table}`, fields.concat(isTasks ? [{ label: 'פעולה', sr: true }] : []), L.rows.map((row) => h('tr', {},
          fields.map((f) => td(cellValue(f, row[f]))), isTasks ? td(taskDoneBtn(row, 'n8n-lt', 'ltask')) : null)))
        : empty('אין רשומות', 'הטבלה ריקה, או שאין רשומות בסינון הזה.');
    }

    /* 5. פעולות: סטטוס הזמנה וטיוטת מסמך */
    const statusOptions = Object.keys(AT_ACTION).filter((s) => (ACTION_ROLES[AT_ACTION[s]] || []).includes(r)).map((s) => ({ value: s, label: AT_ORDER[s] }));
    const statusForm = keepDraft(h('form', { class: 'stack', novalidate: true },
      h('div', { class: 'form-grid' },
        UI.field({ id: 'n8n-ord', name: 'orderId', label: 'מספר הזמנה', dir: 'ltr', maxlength: 12, placeholder: 'ORD-0000' }),
        UI.field({ id: 'n8n-ord-status', name: 'status', label: 'מצב חדש', type: 'select', options: [{ value: '', label: 'בחירה…' }].concat(statusOptions) })),
      h('p', { class: 'hint' }, 'אפשר לעבור רק למצב הבא המותר (למשל חדשה ← שולמה ← נשלחה). אישור תשלום ידני יוצר גם טיוטת מסמך.'),
      h('button', { type: 'submit', class: 'btn btn-primary', id: 'n8n-ord-go', disabled: !ready || !statusOptions.length }, 'עדכון המצב'),
      n8nMsg('status')), 'status');
    statusForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(statusForm);
      const orderId = String(fd.get('orderId') || '').trim().toUpperCase();
      const status = String(fd.get('status') || '');
      const errs = {};
      if (!/^ORD-\d{4,6}$/u.test(orderId)) errs.orderId = 'מספר בצורה ORD-0000';
      if (!status) errs.status = 'נא לבחור מצב';
      if (UI.showErrors(statusForm, errs, { orderId: 'n8n-ord', status: 'n8n-ord-status' })) return;
      const btn = statusForm.querySelector('#n8n-ord-go');
      busyBtn(btn, true);
      const res = await api.staffCall('order.status', { orderId, status });
      if (res.ok) setMsg('status', 'ok', `ההזמנה ${res.orderId} עודכנה: ${AT_ORDER[res.from] || res.from || '—'} ← ${AT_ORDER[res.to] || res.to}.${res.invoice === 'draft' ? ' נוצרה טיוטת מסמך, והיא תיבדק אוטומטית.' : ''}`);
      else setMsg('status', 'bad', failText(res));
      state.focusAfter = '#n8n-ord-go';
      render('data');
    });

    const canDraft = r === 'manager' || r === 'sales';
    let draftForm = null;
    if (canDraft) {
      draftForm = keepDraft(h('form', { class: 'stack', novalidate: true },
        h('div', { class: 'form-grid' },
          UI.field({ id: 'n8n-doc', name: 'docType', label: 'סוג מסמך', type: 'select', options: [{ value: '', label: 'בחירה…' }].concat(Object.keys(AT_DOC).map((k) => ({ value: k, label: AT_DOC[k] }))) }),
          UI.field({ id: 'n8n-doc-cust', name: 'customerId', label: 'מספר לקוח', dir: 'ltr', maxlength: 10, placeholder: 'CUST-0000' }),
          UI.field({ id: 'n8n-doc-ord', name: 'orderId', label: 'מספר הזמנה', dir: 'ltr', maxlength: 12, placeholder: 'ORD-0000', optional: true }),
          UI.field({ id: 'n8n-doc-total', name: 'total', label: 'סכום כולל מע"מ (₪)', type: 'number', inputmode: 'decimal', dir: 'ltr', maxlength: 12 }),
          UI.field({ id: 'n8n-doc-paid', name: 'paymentStatus', label: 'בחשבונית מס: שולם?', type: 'select', options: [{ value: 'Unpaid', label: 'עוד לא שולם' }, { value: 'Paid', label: 'שולם' }] }),
          UI.field({ id: 'n8n-doc-desc', name: 'description', label: 'תיאור', type: 'textarea', rows: 2, maxlength: 500, wide: true })),
        h('p', { class: 'hint' }, 'הטיוטה נבדקת אוטומטית ומקבלת מספר מסמך. להזמנה שבוטלה או זוכתה לא נוצר מסמך.'),
        h('button', { type: 'submit', class: 'btn btn-primary', id: 'n8n-doc-go', disabled: !ready }, 'יצירת טיוטה'),
        n8nMsg('draft')), 'draft');
      draftForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(draftForm);
        const p = {
          docType: String(fd.get('docType') || ''), customerId: String(fd.get('customerId') || '').trim().toUpperCase(), orderId: String(fd.get('orderId') || '').trim().toUpperCase(),
          total: Number(fd.get('total')), paymentStatus: String(fd.get('paymentStatus') || 'Unpaid'), description: String(fd.get('description') || '').trim(),
        };
        const errs = {};
        if (!p.docType) errs.docType = 'נא לבחור סוג מסמך';
        if (!/^CUST-\d{4}$/u.test(p.customerId)) errs.customerId = 'מספר בצורה CUST-0000';
        if (p.orderId && !/^ORD-\d{4,6}$/u.test(p.orderId)) errs.orderId = 'מספר בצורה ORD-0000, או ריק';
        if (!(p.total > 0)) errs.total = 'סכום חיובי';
        if (p.description.length < 2) errs.description = 'תיאור קצר (2–500 תווים)';
        if (UI.showErrors(draftForm, errs, { docType: 'n8n-doc', customerId: 'n8n-doc-cust', orderId: 'n8n-doc-ord', total: 'n8n-doc-total', description: 'n8n-doc-desc' })) return;
        const btn = draftForm.querySelector('#n8n-doc-go');
        busyBtn(btn, true);
        const res = await api.staffCall('invoice.draft', p);
        if (res.ok) { setMsg('draft', 'ok', res.message || 'הטיוטה נשמרה.'); state.n8n.drafts.draft = {}; } else setMsg('draft', 'bad', failText(res));
        state.focusAfter = '#n8n-doc-go';
        render('data');
      });
    }

    const connLine = st.configured && st.reached
      ? h('p', { class: 'notice api-ok' }, 'מחובר לשרת. המספרים במסך הזה נטענים מהשרת. שאר המסכים מציגים את נתוני ההדגמה.')
      : h('p', { class: 'notice notice-warn' }, st.configured
        ? 'יש כתובת, אבל עוד לא התקבלה תשובה מהשרת. צריך קוד צוות ובדיקת חיבור.'
        : 'לא מחובר לשרת. המערכת עובדת על הנתונים המקומיים. כדי להתחבר צריך כתובת שרת וקוד צוות.');

    main.append(h('div', { class: 'page' },
      pageHead('חיבור לשרת', 'לוח בקרה ורשימות מהשרת, עדכון מצב הזמנה, טיוטת מסמך ועדכון משימה.'),
      connLine,
      h('div', { class: 'settings-grid' },
        panel('כתובת השרת', urlForm),
        panel('קוד צוות', keyForm),
        panel('בדיקת חיבור ולוח בקרה חי', h('div', { class: 'stack' }, h('div', { class: 'btn-row' }, checkBtn), n8nMsg('check'), dashBody), { cls: 'panel-wide' }),
        panel('רשימות מהשרת', h('div', { class: 'stack' },
          h('div', { class: 'toolbar-row' }, tableSel, typeSel, limitSel, loadBtn),
          h('p', { class: 'hint' }, 'מיילים וטלפונים מוצגים חלקית. בטבלת המשימות, סוג ריק נחשב מכירות.'),
          n8nMsg('list'), listBody, S.list && S.list.table === 'Tasks' ? n8nMsg('ltask') : null), { cls: 'panel-wide' }),
        panel('עדכון מצב הזמנה', statusForm),
        draftForm ? panel('טיוטת מסמך ידנית', draftForm) : null)));
  };

  /* ---------- מסמכים וקבלות ---------- */
  /* כל מסמכי המס שהופקו להזמנות (חשבונית מס, חשבונית מס-קבלה, חשבונית זיכוי). כל מסמך נפתח להדפסה.
     כשיש חיבור וקוד צוות: גם המסמכים שהשרת הפיק (Airtable), עם הקישור ל-PDF ב-Drive */
  function docHref(d) { return `../invoice/#/${encodeURIComponent(d.orderId)}/${encodeURIComponent(d.number)}`; }
  function docMsg() {
    const m = state.documents.msg;
    return h('p', { id: 'docs-msg', class: `api-result${m ? ` api-${m.kind}` : ''}`, role: 'status', 'aria-live': 'polite', tabindex: '-1' }, m ? m.text : '');
  }

  VIEWS.documents = function () {
    const D = state.documents;
    // קישור מלוח הבקרה, למשל #/documents?status=unpaid. מצב לא מוכר לא נכנס לסינון
    if (state.query.has('status')) { const s = state.query.get('status'); D.status = CC.DOC_STATUS[s] ? s : ''; }
    if (state.query.toString()) history.replaceState(null, '', '#/documents');
    state.query = new URLSearchParams();
    const docs = db.documents();
    const custs = customersById();
    const ym = todayIso().slice(0, 7);
    const monthOf = (iso) => isoDay(new Date(iso)).slice(0, 7);
    const month = docs.filter((d) => monthOf(d.issuedAt) === ym);
    const credits = docs.filter((d) => Number(d.amount) < 0);
    const sum = (list) => list.reduce((n, d) => n + (Number(d.amount) || 0), 0);
    const kpi = (label, value, context, kind) => h('li', { class: `kpi${kind ? ` kpi-${kind}` : ''}` }, h('p', { class: 'kpi-label' }, label), h('p', { class: 'kpi-value num' }, value), context ? h('p', { class: 'kpi-context' }, context) : null);

    /* מצב כל מסמך מקומי לפי התשלום של ההזמנה שלו (שולם / לא שולם / זוכה) */
    const payOf = {};
    db.orders().forEach((o) => { payOf[o.id] = o.payment ? o.payment.status : ''; });
    const localRows = CC.localDocRows(docs, (id) => payOf[id], (id) => (custs[id] || {}).name);
    const st = api ? api.status() : null;
    const ready = !!(st && st.configured && st.hasStaffKey);
    const srvRows = ready && D.server && Array.isArray(D.server.rows) ? CC.serverDocRows(D.server.rows) : [];
    const filtered = () => !!(D.q.trim() || D.type || D.status);
    const clearBtn = () => h('button', {
      type: 'button', class: 'btn btn-ghost btn-sm',
      on: { click: () => { D.q = ''; D.type = ''; D.status = ''; state.focusAfter = '#docs-q'; render('data'); } },
    }, 'ניקוי החיפוש והסינון');
    const chipOf = (status) => { const s = CC.DOC_STATUS[status] || CC.DOC_STATUS.unknown; return UI.chip(s.kind, s.label); };

    const tableHost = h('div', {});
    const count = liveCount('');
    const srvHost = h('div', { class: 'docs-srv' });
    const srvCount = h('p', { class: 'hint' });
    const drawServer = (shownSrv) => {
      UI.clear(srvHost);
      if (!D.server || !Array.isArray(D.server.rows)) return;
      srvCount.textContent = srvRows.length ? `מוצגים ${UI.num(shownSrv.length)} מתוך ${UI.num(srvRows.length)} המסמכים שנטענו. החיפוש והסינון שלמעלה חלים גם על הרשימה הזאת.` : '';
      if (!srvRows.length) { srvHost.append(empty('אין עדיין מסמכים בשרת', 'מסמך נוצר בשרת אחרי שתשלום על הזמנה מהאתר מאושר.')); return; }
      if (!shownSrv.length) { srvHost.append(empty('אין מסמכים מהשרת בסינון הזה', 'נסו סוג, מצב או חיפוש אחר.', clearBtn())); return; }
      const fields = ['InvoiceNumber', 'DocType', 'IssueDate', 'CustomerId', 'OrderId', 'Total', 'Status', 'PaymentStatus', 'PdfUrl'];
      const labels = { InvoiceNumber: 'מספר', DocType: 'סוג', IssueDate: 'תאריך', CustomerId: 'לקוח', OrderId: 'הזמנה', Total: 'סכום', Status: 'מצב ההפקה', PaymentStatus: 'תשלום', PdfUrl: 'PDF' };
      srvHost.append(table('מסמכים מהשרת', fields.map((f) => labels[f]), shownSrv.map(({ src: row }) => h('tr', {}, fields.map((f) => {
        if (f === 'Total') return td(row.Total === undefined || row.Total === null || row.Total === '' ? '—' : UI.money(Number(row.Total)), 'num');
        if (f === 'PaymentStatus') return td(row.PaymentStatus === 'Paid' ? 'שולם' : row.PaymentStatus === 'Unpaid' ? 'לא שולם' : cellValue(f, row[f]));
        if (f === 'DocType') return td(row.DocType ? CC.docTypeLabel(row.DocType) : '—');
        // קישור רק לכתובת https שהשרת שמר. בלי כתובת: עוד אין PDF
        if (f === 'PdfUrl') {
          return td(/^https:\/\//u.test(String(row.PdfUrl || ''))
            ? h('a', { href: String(row.PdfUrl), target: '_blank', rel: 'noopener noreferrer' }, 'פתיחת ה-PDF', h('span', { class: 'sr-only' }, ` של מסמך ${String(row.InvoiceNumber || '')} (נפתח בלשונית חדשה)`))
            : '—');
        }
        return td(cellValue(f, row[f]));
      })))));
    };
    const draw = () => {
      const f = { q: D.q, type: D.type, status: D.status };
      const shown = CC.filterDocs(localRows, f);
      const shownSrv = CC.filterDocs(srvRows, f);
      count.textContent = `${UI.num(shown.length)} מסמכים${srvRows.length ? ` בדפדפן · ${UI.num(shownSrv.length)} מסמכים מהשרת` : ''}`;
      UI.clear(tableHost);
      tableHost.append(shown.length
        ? table('מסמכי מס', ['מספר', 'סוג', 'תאריך', 'הזמנה', 'לקוח', 'מצב', { label: 'סכום', end: true }, { label: 'פתיחה', sr: true }], shown.map(({ src: d, status }) => {
          const c = custs[d.customerId];
          return h('tr', {},
            td(ltr(d.number, 'mono')),
            td(Number(d.amount) < 0 ? UI.chip('warn', d.type) : d.type),
            td(UI.date(d.issuedAt)),
            td(orderLink(d.orderId)),
            td(c ? link(`#/customers/${encodeURIComponent(c.id)}`, c.name) : ltr(d.customerId || '—', 'mono')),
            td(chipOf(status)),
            td(UI.money(d.amount), 'end num'),
            td(h('a', { class: 'btn btn-ghost btn-sm', href: docHref(d), target: '_blank', rel: 'noopener' }, 'פתיחה', h('span', { class: 'sr-only' }, ` של מסמך ${d.number} (נפתח בלשונית חדשה)`))));
        }))
        : empty('אין מסמכים בסינון הזה', docs.length ? 'נסו סוג, מצב או חיפוש אחר.' : 'מסמך מס נוצר אוטומטית כשהתשלום על הזמנה מאושר.', docs.length && filtered() ? clearBtn() : null));
      drawServer(shownSrv);
    };
    draw();

    /* מסמכים מהשרת */
    let serverBody;
    if (!ready) {
      serverBody = h('div', { class: 'stack' },
        h('p', {}, 'כאן מופיעים המסמכים שהשרת הפיק אחרי תשלום באתר: מספר רץ, סוג, סכום, מצב ההפקה וקישור ל-PDF בתיקייה ב-Google Drive.'),
        h('p', { class: 'hint' }, st && st.configured ? 'כדי לטעון אותם צריך קוד צוות בלשונית הזאת.' : 'כדי לטעון אותם צריך חיבור לשרת וקוד צוות.'),
        link('#/n8n', 'למסך חיבור לשרת'));
    } else {
      const loadBtn = h('button', { type: 'button', class: 'btn btn-ghost', id: 'docs-load' }, UI.icon('download'), D.server ? 'רענון מהשרת' : 'טעינת המסמכים מהשרת');
      loadBtn.addEventListener('click', async () => {
        busyBtn(loadBtn, true);
        const res = await api.staffCall('list', { table: 'Invoices', limit: 100 });
        if (res.ok) { D.server = res; D.msg = { kind: 'ok', text: `נטענו ${UI.num(res.count)} מתוך ${UI.num(res.total)} מסמכים מהשרת.` }; } else { D.server = null; D.msg = { kind: 'bad', text: failText(res) }; }
        state.focusAfter = '#docs-load';
        render('data');
      });
      serverBody = h('div', { class: 'stack' }, h('div', { class: 'btn-row' }, loadBtn), docMsg(), D.server ? srvCount : null, srvHost);
    }

    main.append(h('div', { class: 'page' },
      pageHead('מסמכים וקבלות', 'כל מסמכי המס שהופקו: חשבוניות מס, חשבוניות מס-קבלה וחשבוניות זיכוי. כל מסמך נפתח להדפסה או לשמירה כ-PDF.'),
      h('ul', { class: 'kpis kpis-4', 'aria-label': 'מדדי מסמכים' },
        kpi('מסמכים החודש', UI.num(month.length), month.length ? `${UI.money(sum(month))} בסך הכול` : 'עוד לא הופקו החודש'),
        kpi('כל המסמכים', UI.num(docs.length), docs.length ? `האחרון: ${UI.date(docs[0].issuedAt)}` : ''),
        kpi('חשבוניות זיכוי', UI.num(credits.length), credits.length ? UI.money(sum(credits)) : 'אין זיכויים', credits.length ? 'warn' : null),
        kpi('סכום כל המסמכים', UI.money(sum(docs)), 'כולל מע"מ, אחרי זיכויים')),
      h('div', { class: 'toolbar' }, h('div', { class: 'toolbar-row' },
        searchBox('docs-q', 'חיפוש לפי מספר מסמך, הזמנה או לקוח', D.q, (v) => { D.q = v; draw(); }),
        selectBox('docs-type', 'סוג מסמך', [{ value: '', label: 'כל הסוגים' }].concat(CC.typeOptions(localRows.concat(srvRows), D.type)), D.type, (v) => { D.type = v; draw(); }),
        selectBox('docs-status', 'מצב', [{ value: '', label: 'כל המצבים' }].concat(CC.statusOptions(localRows.concat(srvRows), D.status)), D.status, (v) => { D.status = v; draw(); }))),
      count,
      tableHost,
      panel('מסמכים שהשרת הפיק (PDF)', serverBody, { cls: 'panel-wide' })));
  };

  /* ---------- נוספים ---------- */
  VIEWS.more = function () {
    const items = SUB.filter((x) => can(x.id));
    main.append(h('div', { class: 'page' },
      pageHead('נוספים', 'כלים לניהול המערכת עצמה: החיבור לשרת, תמונות המוצרים, וגיבוי ותיקון של הנתונים.'),
      h('ul', { class: 'more-grid', role: 'list' }, items.map((x) => h('li', {},
        h('a', { class: 'more-card', href: `#/${x.id}` }, UI.icon(x.icon, 'more-ico'), h('span', { class: 'more-title' }, x.label), h('span', { class: 'more-text' }, x.text)))))));
  };

  /* ---------- ייצוא וייבוא נתונים ---------- */
  /* קובץ JSON אחד עם כל הנתונים שבדפדפן (בלי סיסמאות). אפשר לתקן אותו ביד ולהעלות חזרה.
     לפני ייבוא: בדיקה מלאה, סיכום, אישור, וגיבוי של המצב הנוכחי (נתוני החנות והלידים) */
  const LEADS_BACKUP_KEY = `${LEADS_KEY}-backup`;
  function downloadFile(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = h('a', { href: url, download: name, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function dataMsg() {
    const m = state.data.msg;
    return h('p', { id: 'data-msg', class: `api-result${m ? ` api-${m.kind}` : ''}`, role: 'status', 'aria-live': 'polite', tabindex: '-1' }, m ? m.text : '');
  }
  function summaryList(s, leadsCount) {
    const row = (label, n) => h('li', {}, h('span', {}, label), h('strong', { class: 'num' }, UI.num(n)));
    return h('ul', { class: 'api-counts', role: 'list' },
      row('מוצרים', s.products), row('לקוחות', s.customers), row('הזמנות', s.orders), row('מסמכי מס', s.documents),
      row('משימות', s.tasks), row('תנועות מלאי', s.stockMoves), leadsCount === null ? null : row('לידים', leadsCount));
  }

  VIEWS.data = function () {
    const S = state.data;
    const exportBtn = h('button', { type: 'button', class: 'btn btn-primary', id: 'data-export' }, UI.icon('download'), 'הורדת קובץ JSON');
    exportBtn.addEventListener('click', async () => {
      const l = await leadsStore.list();
      const payload = { kind: 'ai-erp-backup', version: 1, exportedAt: new Date().toISOString(), store: db.exportSnapshot(), leads: l.leads || [] };
      downloadFile(`shon-electronics-data-${todayIso()}.json`, JSON.stringify(payload, null, 2), 'application/json');
      UI.toast('קובץ הנתונים ירד');
    });

    const fileInput = h('input', { type: 'file', id: 'data-file', accept: '.json,application/json' });
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files && fileInput.files[0];
      S.pending = null;
      if (!f) return;
      const done = (kind, textValue) => { S.msg = { kind, text: textValue }; state.focusAfter = '#data-msg'; render('data'); };
      if (f.size > 5000000) { done('bad', 'הקובץ גדול מדי (עד 5MB).'); return; }
      let obj;
      try { obj = JSON.parse(await f.text()); } catch (error) { done('bad', 'זה לא קובץ JSON תקין. בדקו שלא נמחקו פסיקים או סוגריים.'); return; }
      const storePart = obj && obj.kind === 'ai-erp-backup' ? obj.store : obj;
      const checked = db.checkSnapshot(storePart);
      if (!checked.ok) { done('bad', `הקובץ לא נקלט: ${checked.error}`); return; }
      const leadsPart = obj && obj.kind === 'ai-erp-backup' && Array.isArray(obj.leads) ? obj.leads : null;
      S.pending = { name: f.name, store: storePart, leads: leadsPart, summary: checked.summary };
      done('ok', `הקובץ "${f.name}" נבדק ותקין. בדקו את הסיכום ולחצו "ייבוא".`);
    });

    let pendingBody = null;
    if (S.pending) {
      const importBtn = h('button', { type: 'button', class: 'btn btn-danger-ghost', id: 'data-import' }, 'ייבוא והחלפת הנתונים');
      importBtn.addEventListener('click', async () => {
        const ok = await confirmDialog('ייבוא נתונים', 'הייבוא מחליף את כל נתוני החנות והמערכת בדפדפן הזה בנתונים מהקובץ. לפני ההחלפה נשמר גיבוי של המצב הנוכחי, ואפשר לחזור אליו במסך הזה.', 'ייבוא', true);
        if (!ok) return;
        const P = S.pending;
        if (P.leads) { try { const cur = localStorage.getItem(LEADS_KEY); if (cur !== null) localStorage.setItem(LEADS_BACKUP_KEY, cur); } catch (error) { /* בלי גיבוי לידים */ } }
        const res = db.importSnapshot(P.store);
        if (!res.ok) { S.msg = { kind: 'bad', text: `הייבוא נכשל: ${res.error}` }; state.focusAfter = '#data-msg'; render('data'); return; }
        let leadsNote = '';
        if (P.leads) {
          const lr = await leadsStore.replaceAll(P.leads);
          leadsNote = lr.ok ? ` ו-${UI.num(lr.count)} לידים` : `. הלידים לא יובאו: ${lr.message || 'שגיאה'}`;
          await loadLeads();
        }
        S.pending = null;
        S.msg = { kind: 'ok', text: `הנתונים יובאו: ${UI.num(res.summary.orders)} הזמנות, ${UI.num(res.summary.products)} מוצרים${leadsNote}. הגיבוי של המצב הקודם נשמר.` };
        state.focusAfter = '#data-msg';
        render('data');
        UI.toast('הנתונים יובאו');
      });
      const cancelBtn = h('button', { type: 'button', class: 'btn btn-ghost', id: 'data-cancel', on: { click: () => { S.pending = null; S.msg = null; state.focusAfter = '#data-file'; render('data'); } } }, 'ביטול');
      pendingBody = h('div', { class: 'stack' }, h('h3', {}, 'מה יש בקובץ'), summaryList(S.pending.summary, S.pending.leads ? S.pending.leads.length : null), h('div', { class: 'btn-row' }, importBtn, cancelBtn));
    }

    const info = db.backupInfo();
    let restoreBody;
    if (info && info.ok) {
      const restoreBtn = h('button', { type: 'button', class: 'btn btn-ghost', id: 'data-restore' }, UI.icon('reset'), 'חזרה לגיבוי');
      restoreBtn.addEventListener('click', async () => {
        const ok = await confirmDialog('חזרה לגיבוי', 'הנתונים בדפדפן יחזרו למצב שבגיבוי. המצב הנוכחי יישמר כגיבוי במקומו, כך שאפשר לבטל גם את זה.', 'חזרה לגיבוי', true);
        if (!ok) return;
        const res = db.restoreBackup();
        if (res.ok) {
          try {
            const lb = localStorage.getItem(LEADS_BACKUP_KEY);
            if (lb !== null) { const cur = localStorage.getItem(LEADS_KEY); localStorage.setItem(LEADS_KEY, lb); if (cur !== null) localStorage.setItem(LEADS_BACKUP_KEY, cur); }
          } catch (error) { /* */ }
          await loadLeads();
        }
        S.msg = res.ok ? { kind: 'ok', text: 'הנתונים חזרו למצב שבגיבוי.' } : { kind: 'bad', text: res.error };
        state.focusAfter = '#data-msg';
        render('data');
      });
      restoreBody = h('div', { class: 'stack' }, h('p', {}, 'יש גיבוי שמור בדפדפן הזה:'), summaryList(info.summary, null), restoreBtn);
    } else {
      restoreBody = h('p', { class: 'hint' }, info && !info.ok ? `יש גיבוי, אבל הוא לא תקין (${info.error}).` : 'אין עדיין גיבוי. גיבוי נשמר אוטומטית לפני כל ייבוא.');
    }

    main.append(h('div', { class: 'page' },
      pageHead('ייצוא וייבוא נתונים', 'להורדת כל הנתונים, לתיקון ידני כשמשהו השתבש, ולהחזרה. הנתונים כאן שמורים בדפדפן הזה בלבד ולא נשלחים לשרת.'),
      dataMsg(),
      h('div', { class: 'settings-grid' },
        panel('ייצוא', h('div', { class: 'stack' },
          h('p', {}, 'קובץ JSON אחד: מוצרים ומלאי, תנועות מלאי, לקוחות, הזמנות ומסמכי מס, תשלומים, פניות, משימות, יומן אוטומציות ולידים. בלי סיסמאות.'),
          exportBtn)),
        panel('ייבוא ותיקון', h('div', { class: 'stack' },
          h('p', {}, 'לתיקון: מורידים את הקובץ, פותחים בעורך טקסט, מתקנים (למשל מלאי, טלפון של לקוח או מצב הזמנה), שומרים ומעלים כאן. המערכת בודקת את הקובץ לפני שהיא מחליפה משהו.'),
          h('div', { class: 'field' }, h('label', { for: 'data-file' }, 'קובץ JSON לייבוא'), fileInput),
          pendingBody)),
        panel('גיבוי', restoreBody))));
  };

  /* ---------- הגדרות ---------- */
  VIEWS.settings = function () {
    const warning = db.warning();
    const storageLine = warning === 'memory' || warning === 'storage'
      ? h('p', { class: 'notice notice-warn' }, 'הדפדפן לא מאפשר שמירה קבועה. השינויים יישמרו רק עד סגירת הלשונית.')
      : h('p', {}, 'החנות ומערכת הניהול עובדות על אותם נתונים, ולכן הזמנה חדשה מופיעה כאן מיד.');
    const resetBtn = h('button', {
      type: 'button', class: 'btn btn-danger-ghost', id: 'reset-btn',
      on: {
        click: async () => {
          const ok = await confirmDialog('איפוס נתוני המערכת', 'כל ההזמנות, הפניות, המשימות והלידים יחזרו למצב ההתחלתי. הזמנות שנוצרו בחנות יימחקו מהדפדפן הזה. אי אפשר לבטל את הפעולה.', 'איפוס הנתונים', true);
          if (!ok) return;
          db.reset();
          await leadsStore.reset();
          await loadLeads();
          state.revealed.clear();
          state.focusAfter = '#reset-btn';
          render('data');
          UI.toast('נתוני המערכת אופסו');
        },
      },
    }, UI.icon('reset'), 'איפוס נתוני המערכת');
    main.append(h('div', { class: 'page' },
      pageHead('הגדרות'),
      h('div', { class: 'settings-grid' },
        panel('חיבור ונתונים', h('div', { class: 'stack' }, storageLine, h('p', { class: 'hint' }, `מצב התחלתי נוצר ב-${UI.dateTime(db.snapshot().seededAt)}.`))),
        panel('תצוגה ונגישות', h('div', { class: 'stack' }, h('p', {}, 'תצוגה כהה או בהירה, גודל טקסט, ניגודיות גבוהה ועצירת אנימציות: בכפתור הנגישות בפינת המסך. ההעדפות נשמרות בדפדפן הזה.'))),
        panel('איפוס', h('div', { class: 'stack' }, h('p', {}, 'מחזיר את כל נתוני החנות והמערכת למצב ההתחלתי.'), resetBtn), { cls: 'panel-danger' }),
        panel('יציאה', h('div', { class: 'stack' }, h('p', {}, `מחובר/ת בתפקיד ${roleName(role())}, בשם המשתמש `, h('bdi', { dir: 'ltr' }, db.session.staffUser() || ''), '.'), h('button', { type: 'button', class: 'btn btn-ghost', on: { click: signOut } }, UI.icon('logout'), 'יציאה מהמערכת'))))));
  };

  /* ---------- יציאה, תפריט נייד ---------- */
  function signOut() {
    db.session.staffSignOut();
    state.revealed.clear();
    history.replaceState(null, '', location.pathname);
    state.path = [];
    render('signout');
    UI.toast('יצאת מהמערכת');
  }
  document.getElementById('signout').addEventListener('click', signOut);

  const side = document.getElementById('side');
  const toggle = document.getElementById('side-toggle');
  function setMenu(open) {
    side.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'סגירת התפריט' : 'פתיחת התפריט');
  }
  toggle.addEventListener('click', () => setMenu(!side.classList.contains('open')));
  side.addEventListener('keydown', (e) => { if (e.key === 'Escape' && side.classList.contains('open')) { setMenu(false); toggle.focus(); } });
  document.getElementById('nav-list').addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });

  document.querySelectorAll('[data-credit]').forEach((n) => { n.textContent = UI.CREDIT; });

  /* ---------- הפעלה ---------- */
  window.addEventListener('hashchange', () => { parseHash(); render('route'); });
  db.onChange(() => queueRender());
  window.addEventListener('storage', async (e) => {
    if (e.key === LEADS_KEY) { await loadLeads(); queueRender(); }
  });

  parseHash();
  loadLeads().finally(() => render('initial'));
})();
