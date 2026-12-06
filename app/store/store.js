/* Shon Electronics · החנות והאזור האישי.
   ניתוב hash, בניית DOM עם SEUI.el בלבד (בלי innerHTML), ונתונים דרך StoreDb.
   שינוי שנעשה בלשונית אחרת (למשל עדכון סטטוס אצל הצוות) מגיע דרך db.onChange ומרענן את התצוגה. */
(function () {
  'use strict';

  const UI = window.SEUI;
  const SD = window.StoreDb;
  const el = UI.el;
  const main = document.getElementById('main');

  let db;
  try {
    db = SD.createStoreDb();
    UI.mediaChoice = (sku) => db.mediaChoice(sku);
  } catch (error) {
    UI.clear(main).append(el('div', { class: 'wrap empty' },
      el('h1', { tabindex: '-1' }, 'החנות לא נטענה'),
      el('p', {}, 'נסו לרענן את העמוד.')));
    return;
  }

  let leads = null;
  try { if (window.LeadsStore && window.LeadsCore) leads = window.LeadsStore.createLeadsStore(); } catch (error) { leads = null; }

  /* תשלום: מתאם אחד מול ספק הסליקה. בסביבה המקומית הספק הוא provider-sim, והמפתחות שלו נוצרים אקראית בדפדפן.
     הסכום תמיד נלקח מההזמנה השמורה. החנות לא מסמנת "שולמה" בעצמה: רק הודעה חתומה מהספק או אישור הצוות */
  let pay = null;
  try {
    if (window.PayAdapter && window.PaySimProvider && window.crypto && window.crypto.subtle) {
      const keys = window.PaySimProvider.loadSimKeys(window.localStorage);
      const provider = window.PaySimProvider.createSimProvider({ storage: window.localStorage, keys });
      pay = window.PayAdapter.createPaymentAdapter({ db, provider, webhookSecret: keys.webhookSecret });
    }
  } catch (error) { pay = null; }
  const ONLINE_PAY = new Set(['card', 'bit', 'wallet']);

  /* n8n (WF13): כשיש כתובת תקינה (מוזנת במערכת הצוות), ליד, הזמנה ואישור תשלום בהדמיה נשלחים גם לשרת.
     בלי כתובת הכול נשאר בדפדפן ("מצב הדגמה"), והצ'אט מציג "לא זמין". הקובץ: app/shared/js/api.js */
  let api = null;
  let sync = null;
  try {
    if (window.AierpApi && window.AIERP_API_CONFIG) {
      api = window.AierpApi.createApiClient({ config: window.AIERP_API_CONFIG, storage: window.localStorage, session: window.sessionStorage });
      sync = window.AierpApi.createStoreSync({
        api, storage: window.localStorage,
        getOrder: (id) => { const o = db.order(id); return o ? { order: o, customer: db.customer(o.customerId) } : null; },
      });
    }
  } catch (error) { api = null; sync = null; }

  const CATS = db.categories();
  const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));
  const SHIP = db.shippingMethods();
  const PAY = db.paymentMethods();
  const FREE_FROM = (window.SE_DATA && window.SE_DATA.freeShippingFrom) || 499;
  const STATUS = SD.ORDER_STATUS;
  const FLOW = SD.FLOW_STEPS;
  const TICKET_TYPES = SD.TICKET_TYPES;
  const TICKET_FOR_CUSTOMER = {
    open: { label: 'פתוחה, בטיפול הצוות', kind: 'info' },
    waiting: { label: 'ממתינה לתשובה שלך', kind: 'warn' },
    resolved: { label: 'טופלה', kind: 'ok' },
  };

  let muting = false;
  let current = { name: '', parts: [] };
  let refreshPending = false;
  const catState = {};
  let checkoutRefresh = null;

  /* ---------- כלים ---------- */
  const calm = () => document.documentElement.getAttribute('data-motion') === 'off'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function mutate(fn) { muting = true; try { return fn(); } finally { muting = false; } }
  async function mutateAsync(fn) { muting = true; try { return await fn(); } finally { muting = false; } }
  function ltr(text, cls) { return el('span', { class: `ltr${cls ? ` ${cls}` : ''}`, dir: 'ltr' }, text); }
  function firstName(name) { return String(name || '').trim().split(/\s+/u)[0] || ''; }
  function byNewest(a, b) { return new Date(b.createdAt) - new Date(a.createdAt); }
  function canBuy(p) { return !!p.preorder || p.stock > 0; }
  function maxQty(p) { return p.preorder ? 5 : Math.max(0, Math.min(p.stock, 5)); }
  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  function stockState(p) {
    if (p.preorder && p.stock <= 0) return { kind: 'warn', label: 'הזמנה מוקדמת', note: true };
    if (p.stock <= 0) return { kind: 'bad', label: 'אזל מהמלאי', note: true };
    if (p.stock <= 3) return { kind: 'warn', label: `נשארו ${p.stock} במלאי`, note: true };
    return { kind: 'ok', label: 'במלאי', note: false };
  }
  function itemsText(order) {
    const first = order.lines[0];
    if (!first) return '';
    const head = first.qty > 1 ? `${first.qty} × ${first.name}` : first.name;
    return order.lines.length > 1 ? `${head} ועוד ${order.lines.length - 1}` : head;
  }
  function shipName(id) { return (SHIP.find((s) => s.id === id) || { name: id }).name; }
  function payName(id) { return (PAY.find((p) => p.id === id) || { name: id }).name; }
  function payLine(payment) {
    const n = payment.installments || 1;
    return payment.method === 'card' && n > 1 ? `${payName(payment.method)}, ${n} תשלומים ללא ריבית` : payName(payment.method);
  }
  function installmentsRule() {
    const p = db.installmentsPolicy();
    return p.maxAbove ? `עד ${p.max} תשלומים ללא ריבית. בקנייה מעל ${UI.money(p.above)} אפשר עד ${p.maxAbove} תשלומים ללא ריבית.` : `עד ${p.max} תשלומים ללא ריבית.`;
  }

  /* ---------- תשלום ---------- */
  /* פותח את דף התשלום של ספק הסליקה. הכפתור נשאר נעול עד המעבר, כך שלחיצה כפולה לא פותחת שני תשלומים */
  async function goToPayment(orderId, button) {
    const lock = (on) => { if (!button) return; button.disabled = on; if (on) button.setAttribute('aria-busy', 'true'); else button.removeAttribute('aria-busy'); };
    if (!pay) {
      UI.toast('דף התשלום לא זמין בדפדפן הזה. ההזמנה שמורה, ואפשר לפנות לשירות.', { kind: 'bad' });
      return false;
    }
    lock(true);
    let res;
    try { res = await mutateAsync(() => pay.createPayment(orderId)); } catch (error) { res = { ok: false, message: 'לא הצלחנו לפתוח את דף התשלום. אפשר לנסות שוב בעוד רגע' }; }
    if (res.ok) { location.href = res.pageUrl; return true; }
    lock(false);
    if (res.error === 'already_paid') {
      UI.toast(res.message, { kind: 'ok' });
      route({ soft: true });
      return false;
    }
    UI.toast(res.message || 'לא הצלחנו לפתוח את דף התשלום', { kind: 'bad' });
    return false;
  }

  /* מצב התשלום כפי שהלקוח רואה אותו. רק תצוגה: שום דבר כאן לא משנה את ההזמנה */
  function payState(o) {
    const attempts = db.paymentsFor(o.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const last = attempts[0];
    if (o.payment.status === 'paid') return { kind: 'ok', short: `שולם ${UI.date(o.payment.paidAt)}`, title: 'התשלום התקבל', text: 'החשבונית הופקה ומחכה לך באזור האישי.' };
    if (o.payment.status === 'refunded') return { kind: 'idle', short: 'זוכה', title: 'התשלום זוכה', text: 'הופקה חשבונית זיכוי.' };
    if (o.status === 'cancelled' || o.payment.status === 'cancelled') return { kind: 'bad', short: 'ההזמנה בוטלה', title: 'ההזמנה בוטלה', text: 'לא בוצע חיוב.' };
    if (o.payment.method === 'bank') {
      return { kind: 'warn', short: 'ממתין להעברה', title: 'ממתינים להעברה הבנקאית', text: `נציג ישלח אליך במייל את פרטי החשבון. בהעברה כתבו את מספר ההזמנה ${o.id}. כשההעברה נקלטת, הצוות מאשר אותה ומפיק חשבונית.` };
    }
    const canPay = !!pay && o.status === 'received' && ONLINE_PAY.has(o.payment.method);
    if (!last) return { kind: 'warn', short: 'ממתין לתשלום', title: 'ההזמנה ממתינה לתשלום', text: 'עוד לא נפתח דף תשלום להזמנה הזאת.', action: canPay ? 'לתשלום' : null };
    if (last.status === 'pending') return { kind: 'warn', short: 'ממתין לאישור התשלום', title: 'ממתינים לאישור התשלום', text: 'אם סיימת לשלם, האישור מספק הסליקה מגיע בדרך כלל תוך דקות, והעמוד מתעדכן. אם עוד לא שילמת, אפשר להמשיך לתשלום.', action: canPay ? 'להמשך לתשלום' : null };
    if (last.status === 'failed') return { kind: 'bad', short: 'התשלום נדחה', title: 'התשלום לא עבר', text: 'לא בוצע חיוב. ההזמנה שמורה וממתינה לתשלום. אפשר לנסות שוב, ואם זה חוזר על עצמו, לפנות לשירות.', action: canPay ? 'לנסות שוב לשלם' : null };
    if (last.status === 'cancelled') return { kind: 'warn', short: 'התשלום בוטל', title: 'התשלום בוטל', text: 'יצאת מדף התשלום בלי לשלם. ההזמנה שמורה וממתינה לתשלום.', action: canPay ? 'לתשלום' : null };
    if (last.status === 'expired') return { kind: 'warn', short: 'ממתין לתשלום', title: 'הזמן לתשלום עבר', text: 'דף התשלום פג תוקף. אפשר לפתוח דף חדש.', action: canPay ? 'לתשלום' : null };
    return { kind: 'warn', short: 'ממתין לתשלום', title: 'ההזמנה ממתינה לתשלום', text: '', action: canPay ? 'לתשלום' : null };
  }
  function payButton(o, label, cls) {
    const btn = el('button', { type: 'button', class: cls || 'btn btn-primary' }, UI.icon('lock'), label);
    btn.addEventListener('click', () => { goToPayment(o.id, btn); });
    return btn;
  }
  function crumbs(items) {
    const ol = el('ol', {});
    items.forEach(([href, label], i) => {
      const last = i === items.length - 1;
      ol.append(el('li', {}, last ? el('span', { 'aria-current': 'page' }, label) : el('a', { href }, label)));
    });
    return el('nav', { class: 'crumbs', 'aria-label': 'מיקום בחנות' }, ol);
  }
  function pageHead(title, sub, extra) {
    return el('header', { class: 'page-head' },
      el('h1', { tabindex: '-1', 'data-focus': '' }, title),
      sub ? el('p', { class: 'page-sub' }, sub) : null,
      extra || null);
  }
  function emptyState(title, text, actions) {
    return el('div', { class: 'empty' },
      el('h2', {}, title),
      text ? el('p', {}, text) : null,
      actions ? el('div', { class: 'empty-actions' }, actions) : null);
  }

  /* ---------- סל ---------- */
  function updateCartBadge() {
    const n = db.cart.count();
    document.querySelectorAll('[data-cart-count]').forEach((b) => { b.textContent = String(n); b.hidden = n === 0; });
    const label = n === 0 ? 'סל קניות, ריק' : `סל קניות, ${n} ${n === 1 ? 'פריט' : 'פריטים'}`; // המספר הגלוי בתגית מופיע גם בשם הנגיש
    document.querySelectorAll('[data-cart-link]').forEach((a) => a.setAttribute('aria-label', label));
  }
  function updateAccountLink() {
    const me = db.session.customer();
    document.querySelectorAll('[data-account-link]').forEach((a) => {
      a.setAttribute('aria-label', me ? `האזור האישי של ${firstName(me.name)}` : 'האזור האישי, כניסה');
      a.classList.toggle('is-in', !!me);
    });
  }
  function addToCart(p, qty) {
    const r = db.cart.add(p.sku, qty || 1);
    if (!r.ok) { UI.toast(r.error, { kind: 'bad' }); return; }
    updateCartBadge();
    UI.toast(r.capped ? `אפשר להזמין עד ${r.max} יחידות מהמוצר הזה. הכמות בסל עודכנה` : `${p.name} נוסף לסל`, {
      kind: r.capped ? 'warn' : 'ok',
      action: { label: 'לסל', run: () => { location.hash = '#/cart'; } },
    });
  }

  /* "הזמנה עכשיו": המוצר נכנס לסל (רק אם עוד לא שם, כדי לא להכפיל כמות) והקונה עובר ישר לקופה */
  function orderNow(p, qty) {
    if (!db.cart.lines().some((l) => l.sku === p.sku)) {
      const r = db.cart.add(p.sku, qty || 1);
      if (!r.ok) { UI.toast(r.error, { kind: 'bad' }); return; }
      updateCartBadge();
    }
    location.hash = '#/checkout';
  }

  /* ---------- רכיבי מוצר ---------- */
  function productCard(p, level) {
    const st = stockState(p);
    return el('article', { class: 'pcard' },
      UI.productMedia(p),
      el('div', { class: 'pcard-body' },
        el('p', { class: 'pcard-brand', dir: 'ltr' }, p.brand),
        el(`h${level || 3}`, { class: 'pcard-title' }, el('a', { href: `#/p/${p.sku}`, class: 'pcard-link' }, p.name)),
        el('div', { class: 'pcard-foot' },
          el('span', { class: 'price num' }, UI.money(p.price)),
          st.note ? el('span', { class: `stock-note stock-${st.kind}` }, st.label) : null)),
      el('button', {
        type: 'button', class: 'pcard-add', 'aria-label': `הוספה לסל: ${p.name}`, disabled: canBuy(p) ? null : true,
        on: { click: () => addToCart(p, 1) },
      }, UI.icon('plus')));
  }
  function productGrid(list, level) {
    const ul = el('ul', { class: 'grid', role: 'list' });
    list.forEach((p) => ul.append(el('li', {}, productCard(p, level))));
    return ul;
  }
  function qtyStepper(cfg) {
    const max = Math.max(1, cfg.max);
    const input = el('input', {
      id: cfg.id, class: 'qty-input num', type: 'number', inputmode: 'numeric', min: 1, max,
      value: Math.min(cfg.value, max), 'aria-label': cfg.label, dataset: cfg.key ? { key: `${cfg.key}-in` } : undefined,
    });
    const dec = el('button', { type: 'button', class: 'qty-btn', 'aria-label': 'הפחתת כמות', dataset: cfg.key ? { key: `${cfg.key}-dec` } : undefined }, UI.icon('minus'));
    const inc = el('button', { type: 'button', class: 'qty-btn', 'aria-label': 'הוספת כמות', dataset: cfg.key ? { key: `${cfg.key}-inc` } : undefined }, UI.icon('plus'));
    function paint(v) { dec.disabled = v <= 1; inc.disabled = v >= max; }
    function set(n) {
      const v = Math.max(1, Math.min(max, Math.floor(Number(n)) || 1));
      input.value = String(v);
      paint(v);
      if (cfg.onChange) cfg.onChange(v);
    }
    dec.addEventListener('click', () => set(Number(input.value) - 1));
    inc.addEventListener('click', () => set(Number(input.value) + 1));
    input.addEventListener('change', () => set(input.value));
    paint(Number(input.value));
    return { node: el('div', { class: 'qty', role: 'group', 'aria-label': cfg.label }, dec, input, inc), get: () => Number(input.value) };
  }

  /* ---------- כותרת, תפריט, חיפוש, תחתית ---------- */
  function initHeader() {
    const brandSlot = document.querySelector('[data-slot="brand"]');
    if (brandSlot) brandSlot.append(UI.brand('#/'));
    const catnav = document.querySelector('[data-slot="catnav"]');
    const menucats = document.querySelector('[data-slot="menucats"]');
    const ul = el('ul', { role: 'list' });
    const ul2 = el('ul', { role: 'list', class: 'menu-cats' });
    CATS.forEach((c) => {
      ul.append(el('li', {}, el('a', { href: `#/c/${c.id}`, dataset: { cat: c.id } }, c.short)));
      ul2.append(el('li', {}, el('a', { href: `#/c/${c.id}`, dataset: { cat: c.id } }, c.name)));
    });
    if (catnav) catnav.append(ul);
    if (menucats) menucats.append(ul2);

    document.querySelectorAll('[data-search]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = form.querySelector('input');
        const q = input.value.trim();
        if (!q) { input.focus(); return; }
        closeMenu(false);
        location.hash = `#/search?q=${encodeURIComponent(q)}`;
      });
    });

    const btn = document.querySelector('[data-menu-btn]');
    const sheet = document.querySelector('[data-menu]');
    if (btn && sheet) {
      btn.addEventListener('click', () => { if (sheet.hidden) openMenu(); else closeMenu(true); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) { e.preventDefault(); closeMenu(true); } });
      document.addEventListener('pointerdown', (e) => {
        if (!sheet.hidden && !sheet.contains(e.target) && !btn.contains(e.target)) closeMenu(false);
      }, true);
    }

    const skip = document.querySelector('.skip');
    if (skip) skip.addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
  }
  function openMenu() {
    const btn = document.querySelector('[data-menu-btn]');
    const sheet = document.querySelector('[data-menu]');
    sheet.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-label', 'סגירת התפריט');
    const first = sheet.querySelector('input, a');
    if (first) first.focus();
  }
  function closeMenu(returnFocus) {
    const btn = document.querySelector('[data-menu-btn]');
    const sheet = document.querySelector('[data-menu]');
    if (!btn || !sheet || sheet.hidden) return;
    sheet.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'תפריט');
    if (returnFocus) btn.focus();
  }

  function renderFooter() {
    const f = document.querySelector('[data-slot="footer"]');
    if (!f) return;
    const col = (title, links) => el('nav', { class: 'foot-col', 'aria-label': title },
      el('h2', {}, title),
      el('ul', { role: 'list' }, links.map(([href, label]) => el('li', {}, el('a', { href }, label)))));
    UI.clear(f).append(
      el('div', { class: 'wrap foot-grid' },
        el('div', { class: 'foot-brand' },
          UI.brand('#/'),
          el('p', {}, 'מחשבים, סמארטפונים, אודיו, גיימינג וצילום מהמותגים המובילים. עם אחריות, החזרות ושירות אחרי הקנייה.')),
        col('קטגוריות', CATS.map((c) => [`#/c/${c.id}`, c.name])),
        col('שירות', [['#/info/shipping', 'משלוחים'], ['#/info/returns', 'החזרות וביטולים'], ['#/info/warranty', 'אחריות'], ['#/info/contact', 'יצירת קשר'], ['#/account', 'האזור האישי']]),
        col('מידע', [['#/info/privacy', 'מדיניות פרטיות'], ['#/info/terms', 'תקנון ותנאי שימוש'], ['#/info/accessibility', 'הצהרת נגישות']])),
      el('div', { class: 'wrap foot-bottom' },
        el('p', { class: 'credit' }, ltr('© 2026 Shon Electronics')),
        el('p', { class: 'credit' }, UI.CREDIT),
        el('a', { class: 'staff-link', href: '../crm/' }, 'כניסת צוות')));
  }

  /* ---------- דף הבית ---------- */
  function viewHome() {
    const all = db.products();
    const node = el('div', { class: 'home' },
      showroomSection(all),
      railsSection(all),
      promiseBand(),
      brandsBand(all));
    return { name: 'home', title: 'אלקטרוניקה פרימיום', node, rawTitle: 'Shon Electronics · אלקטרוניקה פרימיום' };
  }

  /* ---------- אולם התצוגה בראש דף הבית ----------
     הקרוסלה של עמודי הקטגוריה (הספירלה), עם לשוניות: "מומלצים" ואחריהן כל עולם מוצרים.
     גוררים או לוחצים על החצים כדי לדפדף. לחיצה על המוצר שבמרכז פותחת את עמוד המוצר,
     ו"הזמנה עכשיו" מכניסה את המוצר לסל ועוברת ישר לקופה. הלשונית והמוצר שנבחרו נשמרים עד רענון הדף. */
  const homeState = { tab: 'featured', orbits: {} };
  function showroomSection(all) {
    const listFor = (id) => (id === 'featured' ? all.filter((p) => p.featured) : all.filter((p) => p.category === id));
    const tabs = [{ id: 'featured', label: 'מומלצים', name: 'מוצרים מומלצים' }]
      .concat(CATS.map((c) => ({ id: c.id, label: c.short, name: c.name })))
      .filter((t) => listFor(t.id).length);
    if (!tabs.some((t) => t.id === homeState.tab)) homeState.tab = tabs.length ? tabs[0].id : 'featured';
    const host = el('div', { class: 'show-host' });
    const buttons = tabs.map((t) => el('button', {
      type: 'button', class: 'show-tab', 'aria-pressed': String(t.id === homeState.tab), dataset: { tab: t.id },
      on: { click: () => { if (homeState.tab !== t.id) { homeState.tab = t.id; paint(); } } },
    }, t.label));
    function paint() {
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === homeState.tab)));
      const t = tabs.find((x) => x.id === homeState.tab);
      if (!t) return;
      const list = listFor(t.id);
      const st = homeState.orbits[t.id] || (homeState.orbits[t.id] = {});
      UI.clear(host).append(list.length >= 2 && window.SEOrbit
        ? orbitSection(list, t.name, st, { orderNow: true, label: `קרוסלת מוצרים: ${t.name}` })
        : productGrid(list, 2));
    }
    paint();
    return el('section', { class: 'stage showroom', 'aria-labelledby': 'show-title' },
      el('div', { class: 'wrap' },
        el('div', { class: 'show-head' },
          el('h1', { id: 'show-title', class: 'show-title', tabindex: '-1', 'data-focus': '' }, 'המוצרים בחנות'),
          el('p', { class: 'show-line' }, 'מחשבים, סמארטפונים, אודיו, גיימינג וצילום מהמותגים המובילים.')),
        el('div', { class: 'show-tabs', role: 'group', 'aria-label': 'בחירת עולם מוצרים' }, ...buttons),
        host));
  }

  /* ---------- ספירלת מוצרים (תצוגה בעמוד קטגוריה) ----------
     הבמה עם הכרטיסים היא תצוגה בלבד: aria-hidden, ובלי שום רכיב שמקבל פוקוס. המוצר שבמרכז מוצג בלוח שמתחתיה,
     ושם גם הפעולות והכפתורים, כך שבמקלדת ובקורא מסך עובדים רק מול הלוח. החישובים נמצאים ב-orbit-core.js.
     סיבוב אוטומטי רק כשאין העדפה להפחתת תנועה. הוא מחכה בזמן ריחוף, כשהבמה מחוץ למסך וכשהלשונית מוסתרת,
     ונעצר לגמרי כשמשתמשים בפוקוס מהמקלדת, בגרירה או בלחיצה. מפעילים אותו מחדש בכפתור. */
  function orbitSection(list, catName, state, opts) {
    const O = window.SEOrbit;
    const cfg = opts || {};
    const n = list.length;
    const m = O.slotCount(n);
    const start = list.findIndex((p) => p.sku === state.orbitSku);
    let active = start < 0 ? 0 : start;
    let playing = state.orbitPlay !== false && !calm();
    let shift = 0;
    let w = 0;
    let drag = null;
    let suppressClick = false;
    const holds = new Set();

    const stage = el('div', { class: 'orbit-stage', 'aria-hidden': 'true' });
    const cards = [];
    for (let i = 0; i < m; i += 1) {
      const p = list[i % n];
      const card = el('div', { class: 'orbit-card', 'data-slot': String(i) },
        UI.productMedia(p),
        el('div', { class: 'orbit-card-body' },
          el('p', { class: 'pcard-brand', dir: 'ltr' }, p.brand),
          el('p', { class: 'orbit-card-title' }, p.name),
          el('p', { class: 'price num' }, UI.money(p.price))));
      cards.push(card);
      stage.append(card);
    }

    const brandEl = el('p', { class: 'pcard-brand orbit-brand', dir: 'ltr' });
    const nameLink = el('a', { class: 'orbit-link' });
    const sum = el('p', { class: 'orbit-sum' });
    const price = el('span', { class: 'price num orbit-price' });
    const stock = el('span', { class: 'stock-note' });
    const info = el('div', { class: 'orbit-info', 'aria-live': 'off', 'aria-atomic': 'true' },
      brandEl, el('h2', { class: 'orbit-name' }, nameLink), sum, el('p', { class: 'orbit-buy' }, price, stock));
    // בדף הבית "הזמנה עכשיו" היא הפעולה הראשית, ו"הוספה לסל" משנית
    const orderBtn = cfg.orderNow ? el('button', { type: 'button', class: 'btn btn-primary' }, 'הזמנה עכשיו', UI.icon('arrow')) : null;
    const addBtn = el('button', { type: 'button', class: cfg.orderNow ? 'btn btn-ghost' : 'btn btn-primary' }, UI.icon('cart'), 'הוספה לסל');
    const more = el('a', { class: 'btn btn-ghost' }, 'לפרטים', UI.icon('arrow'));
    const counter = el('p', { class: 'orbit-count num' });
    const playBtn = el('button', { type: 'button', class: 'icon-btn orbit-play' });
    const prevBtn = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'המוצר הקודם' }, UI.icon('chev-prev'));
    const nextBtn = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'המוצר הבא' }, UI.icon('chev-next'));

    const section = el('section', { class: 'orbit', 'aria-roledescription': 'קרוסלה', 'aria-label': cfg.label || `ספירלת מוצרים: ${catName}` },
      stage,
      el('div', { class: 'orbit-panel' },
        info,
        el('div', { class: 'orbit-actions' }, orderBtn, addBtn, more),
        el('div', { class: 'orbit-ctrl' }, playBtn, prevBtn, counter, nextBtn)));

    const dir = () => (getComputedStyle(section).direction === 'rtl' ? -1 : 1);
    const current = () => list[(((active % m) + m) % m) % n];

    function layout() {
      w = cards[0].offsetWidth || w;
      const d = dir();
      cards.forEach((card, i) => {
        const o = O.offset(i, active - shift, m);
        const ps = O.pose(o, w, d);
        card.style.transform = `translate3d(${ps.x}px, 0, ${ps.z}px) rotateY(${ps.ry}deg)`;
        card.style.opacity = String(ps.opacity);
        card.style.zIndex = String(ps.zIndex);
        card.style.pointerEvents = ps.opacity < 0.05 ? 'none' : '';
        card.style.setProperty('--dim', String(ps.dim));
        card.classList.toggle('is-center', Math.abs(o) < 0.5);
      });
    }
    function paintInfo() {
      const p = current();
      const st = stockState(p);
      state.orbitSku = p.sku;
      brandEl.textContent = p.brand;
      nameLink.textContent = p.name;
      nameLink.setAttribute('href', `#/p/${p.sku}`);
      sum.textContent = p.summary || '';
      price.textContent = UI.money(p.price);
      stock.textContent = st.note ? st.label : '';
      stock.className = `stock-note${st.note ? ` stock-${st.kind}` : ''}`;
      addBtn.disabled = !canBuy(p);
      addBtn.setAttribute('aria-label', `הוספה לסל: ${p.name}`);
      if (orderBtn) {
        orderBtn.disabled = !canBuy(p);
        orderBtn.setAttribute('aria-label', `הזמנה עכשיו: ${p.name}`);
      }
      more.setAttribute('href', `#/p/${p.sku}`);
      more.setAttribute('aria-label', `לפרטים: ${p.name}`);
      counter.textContent = `${list.indexOf(p) + 1} מתוך ${n}`;
    }
    function paintPlay() {
      UI.clear(playBtn).append(UI.icon(playing ? 'pause' : 'play'));
      playBtn.setAttribute('aria-label', playing ? 'עצירת הסיבוב האוטומטי' : 'הפעלת הסיבוב האוטומטי');
      // בזמן סיבוב אוטומטי לא מקריאים כל החלפה. כשהסיבוב עצור, המוצר החדש מוקרא
      info.setAttribute('aria-live', playing ? 'off' : 'polite');
    }
    function stop() {
      if (!playing) return;
      playing = false;
      state.orbitPlay = false;
      paintPlay();
    }
    function go(delta, byUser) {
      if (byUser) stop();
      active = (((active + delta) % m) + m) % m;
      layout();
      paintInfo();
    }

    playBtn.addEventListener('click', () => {
      playing = !playing;
      state.orbitPlay = playing;
      paintPlay();
      if (playing) holds.delete('focus');
    });
    prevBtn.addEventListener('click', () => go(-1, true));
    nextBtn.addEventListener('click', () => go(1, true));
    addBtn.addEventListener('click', () => { stop(); addToCart(current(), 1); });
    if (orderBtn) orderBtn.addEventListener('click', () => { stop(); orderNow(current()); });
    section.addEventListener('keydown', (e) => {
      if (e.target.closest('input, select, textarea')) return;
      const fwd = dir() === -1 ? 'ArrowLeft' : 'ArrowRight';
      const back = dir() === -1 ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === fwd) { e.preventDefault(); go(1, true); }
      else if (e.key === back) { e.preventDefault(); go(-1, true); }
    });
    section.addEventListener('focusin', (e) => {
      // פוקוס מהמקלדת עוצר את הסיבוב (לחיצת עכבר על הכפתורים מטופלת בכפתורים עצמם)
      if (e.target.matches(':focus-visible') && e.target !== playBtn) stop();
    });
    section.addEventListener('mouseenter', () => holds.add('hover'));
    section.addEventListener('mouseleave', () => holds.delete('hover'));

    /* לחיצה על כרטיס בצד מביאה אותו למרכז. לחיצה על הכרטיס שבמרכז פותחת את עמוד המוצר */
    stage.addEventListener('click', (e) => {
      if (suppressClick) return;
      const card = e.target.closest('.orbit-card');
      if (!card) return;
      const i = Number(card.getAttribute('data-slot'));
      const o = Math.round(O.offset(i, active, m));
      if (o === 0) location.hash = `#/p/${list[i % n].sku}`;
      else go(o, true);
    });
    /* גרירה עם עכבר או אצבע: הכרטיסים זזים עם היד, ובשחרור נעצרים על הכרטיס הקרוב. גלילה למעלה ולמטה לא נחסמת */
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) < 8) return;
        if (Math.abs(e.clientY - drag.y) > Math.abs(dx)) { drag = null; return; }
        drag.moved = true;
        stage.setPointerCapture(e.pointerId);
        stage.classList.add('is-dragging');
        stop();
      }
      shift = O.dragShift(dx, w, dir());
      layout();
    });
    function endDrag(e, cancel) {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = drag.moved;
      const dx = e.clientX - drag.x;
      drag = null;
      if (!moved) return;
      stage.classList.remove('is-dragging');
      shift = 0;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      if (cancel) layout();
      else go(O.stepsForDrag(dx, w, dir()), true);
    }
    stage.addEventListener('pointerup', (e) => endDrag(e, false));
    stage.addEventListener('pointercancel', (e) => endDrag(e, true));

    const timer = setInterval(() => {
      if (!section.isConnected) { clearInterval(timer); return; }
      if (playing && !holds.size && document.visibilityState === 'visible') go(1);
    }, 3600);
    if (window.IntersectionObserver) {
      new IntersectionObserver((entries) => {
        entries.forEach((en) => { if (en.isIntersecting) holds.delete('offscreen'); else holds.add('offscreen'); });
      }).observe(stage);
    }
    if (window.ResizeObserver) new ResizeObserver(() => layout()).observe(stage);
    requestAnimationFrame(layout);
    paintInfo();
    paintPlay();
    return section;
  }

  /* ---------- קרוסלה לכל עולם מוצרים (דף הבית) ----------
     לכל עולם שורה משלו: כותרת, קישור לכל הדגמים, וכרטיסים שגוללים הצידה (אצבע, גלגלת, Tab או החצים).
     בכרטיס: תמונה, הנתון העיקרי (גודל מסך, גודל או משקל, רק אם הוא כתוב במפרט), מחיר ועלות משלוח בשליח.
     לחיצה על כרטיס פותחת את עמוד המוצר עם כל הפרטים. */
  const SIZE_KEYS = ['גודל', 'מסך', 'מסך פנימי', 'משקל'];
  function keyFact(p) {
    for (const k of SIZE_KEYS) {
      const hit = (p.specs || []).find(([key]) => key === k);
      if (!hit) continue;
      const v = String(hit[1]);
      if (k.startsWith('מסך')) {
        const m = /(\d+(?:\.\d+)?)\s*אינץ'/u.exec(v);
        return { label: 'גודל מסך', value: m ? `${m[1]} אינץ'` : v };
      }
      return { label: k, value: v };
    }
    return null;
  }
  const COURIER = SHIP.find((m) => m.id === 'courier') || SHIP[0];
  // אותו כלל כמו בסל ובקופה (store-db: shippingCost): חינם רק בשיטה שמסומנת freeAbove ומהסכום שנקבע
  function shipCost(method, amount) { return method.freeAbove && amount >= FREE_FROM ? 0 : method.price; }
  const SHIP_KEY = 'se-ship-v1';
  const SHIP_SHORT = { courier: 'שליח', locker: 'נקודת איסוף', express: 'אקספרס' };
  function shipPref() {
    let v = null;
    try { v = sessionStorage.getItem(SHIP_KEY); } catch (e) { v = null; }
    return SHIP.some((m) => m.id === v) ? v : COURIER.id;
  }
  function setShipPref(id) { try { sessionStorage.setItem(SHIP_KEY, id); } catch (e) { /* אחסון חסום: הבחירה פשוט לא נשמרת */ } }
  function motionOk() {
    const m = document.documentElement.dataset.motion;
    return m === 'on' || (m !== 'off' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // במקלדת: כרטיס שקיבל פוקוס וחתוך בקצה נגלל כולו לתוך השורה
  function keepFocusInView(track) {
    track.addEventListener('focusin', (e) => {
      const li = e.target.closest('.rail-item');
      if (!li) return;
      const r = li.getBoundingClientRect();
      const t = track.getBoundingClientRect();
      if (r.left < t.left + 1 || r.right > t.right - 1) li.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: motionOk() ? 'smooth' : 'auto' });
    });
  }

  function railCard(p) {
    const st = stockState(p);
    const fact = keyFact(p);
    const ship = shipCost(COURIER, p.price);
    return el('article', { class: 'pcard rcard' },
      UI.productMedia(p),
      el('div', { class: 'pcard-body' },
        el('p', { class: 'pcard-brand', dir: 'ltr' }, p.brand),
        el('h3', { class: 'pcard-title' }, el('a', { href: `#/p/${p.sku}`, class: 'pcard-link' }, p.name)),
        el('div', { class: 'pcard-foot' },
          el('span', { class: 'price num' }, UI.money(p.price)),
          st.note ? el('span', { class: `stock-note stock-${st.kind}` }, st.label) : null),
        el('p', { class: `rcard-ship${ship === 0 ? ' is-free' : ''}` }, UI.icon('truck'),
          ship === 0 ? 'משלוח חינם' : `משלוח ${UI.money(ship)}`),
        fact ? el('p', { class: 'rcard-fact' }, el('span', { class: 'sr-only' }, `${fact.label}: `), fact.value) : null));
  }

  function railSection(cat, all) {
    const list = all.filter((p) => p.category === cat.id);
    if (!list.length) return null;
    const lead = list.find((p) => p.featured) || list[0];
    const art = window.SEIcons && lead.kind ? window.SEIcons.draw(lead.kind) : null;
    const titleId = `rail-${cat.id}`;
    const track = el('ul', { class: 'rail-track', role: 'list' });
    list.forEach((p) => track.append(el('li', { class: 'rail-item' }, railCard(p))));
    // החצים עוזרים לעכבר. במקלדת עוברים בין הכרטיסים ב-Tab, והשורה נגללת לבד
    const prev = el('button', { type: 'button', class: 'icon-btn rail-btn', tabindex: '-1' }, UI.icon('chev-prev'));
    const next = el('button', { type: 'button', class: 'icon-btn rail-btn', tabindex: '-1' }, UI.icon('chev-next'));
    const section = el('section', { class: 'rail', 'aria-labelledby': titleId },
      el('div', { class: 'wrap' },
        el('div', { class: 'rail-head' },
          el('div', { class: 'rail-heading' },
            art ? el('span', { class: 'rail-icon', 'aria-hidden': 'true' }, art) : null,
            el('div', { class: 'rail-titles' },
              el('h2', { id: titleId, class: 'rail-title' }, cat.name),
              el('p', { class: 'rail-line' }, cat.line))),
          el('div', { class: 'rail-tools' },
            el('a', { class: 'rail-all', href: `#/c/${cat.id}` }, `לכל ${list.length} הדגמים`, el('span', { class: 'sr-only' }, ` של ${cat.name}`), UI.icon('arrow')),
            el('div', { class: 'rail-nav', 'aria-hidden': 'true' }, prev, next))),
        track));
    /* קרוסלה: הכרטיס שבמרכז ישר ובגודל מלא, והכרטיסים בצדדים קטנים יותר ומוטים אליו.
       הגלילה עצמה רגילה (אצבע, גלגלת, החצים או Tab) עם הצמדה למרכז, ולכן היא חלקה גם בטלפון.
       לחיצה על כרטיס בצד מביאה אותו למרכז. רק transform. כשהתנועה כבויה: בלי הטיה ובלי הקטנה */
    const items = [...track.children];
    function centerOn(li, smooth) {
      const r = li.getBoundingClientRect();
      const t = track.getBoundingClientRect();
      const d = (r.left + r.width / 2) - (t.left + t.width / 2);
      if (Math.abs(d) > 1) track.scrollBy({ left: d, behavior: smooth && motionOk() ? 'smooth' : 'auto' });
    }
    function centerIndex() {
      const t = track.getBoundingClientRect();
      const mid = t.left + t.width / 2;
      let best = 0;
      let bestD = Infinity;
      items.forEach((li, i) => {
        const r = li.getBoundingClientRect();
        const d = Math.abs(r.left + r.width / 2 - mid);
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    }
    function flow() {
      const t = track.getBoundingClientRect();
      const mid = t.left + t.width / 2;
      const on = motionOk();
      items.forEach((li) => {
        const r = li.getBoundingClientRect();
        const o = Math.max(-1.5, Math.min(1.5, (r.left + r.width / 2 - mid) / (r.width || 1)));
        const a = Math.min(Math.abs(o), 1);
        // משמאל למרכז: מוטה ימינה, ומימין: שמאלה. כמו בספירלה שבראש העמוד
        li.style.transform = on ? `perspective(1000px) rotateY(${(-o * 16).toFixed(2)}deg) scale(${(1 - a * 0.12).toFixed(3)})` : '';
        li.classList.toggle('is-center', Math.abs(o) < 0.5);
      });
    }
    // "הבא" = המוצר הבא ברשימה. בעברית הוא משמאל
    function go(delta) {
      const i = Math.max(0, Math.min(items.length - 1, centerIndex() + delta));
      centerOn(items[i], true);
    }
    prev.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));
    track.addEventListener('click', (e) => {
      const li = e.target.closest('.rail-item');
      // e.detail === 0: Enter מהמקלדת. אז פותחים את המוצר כרגיל
      if (!li || li.classList.contains('is-center') || e.detail === 0) return;
      e.preventDefault();
      centerOn(li, true);
    });
    track.addEventListener('focusin', (e) => {
      const li = e.target.closest('.rail-item');
      if (li && !li.classList.contains('is-center')) centerOn(li, true);
    });
    let ro = null;
    let raf = 0;
    let ready = false;
    function paint() {
      raf = 0;
      if (!track.isConnected) { if (ro) ro.disconnect(); return; }
      if (!ready && track.clientWidth > 0) {
        ready = true;
        // בטלפון מתחילים מהמוצר הראשון. כשיש מקום לכמה כרטיסים, מתחילים מהאמצע כדי שהשורה תהיה מאוזנת
        const w = items[0].getBoundingClientRect().width || 1;
        centerOn(items[track.clientWidth > w * 2.6 ? Math.floor((items.length - 1) / 2) : 0], false);
      }
      const i = centerIndex();
      prev.disabled = i === 0;
      next.disabled = i === items.length - 1;
      section.classList.toggle('is-static', items.length < 2);
      flow();
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    track.addEventListener('scroll', schedule, { passive: true });
    if ('ResizeObserver' in window) { ro = new ResizeObserver(schedule); ro.observe(track); }
    schedule();
    return section;
  }

  function railsSection(all) {
    return el('div', { class: 'rails' }, CATS.map((c) => railSection(c, all)));
  }

  /* ---------- מוצרים משלימים ----------
     מה עוד שימושי לצרף (קונסולה → טלוויזיה ואוזניות, נייד → עכבר ומסך).
     הרשימה נבחרה ידנית ב-shared/js/complements.js. בכל כרטיס: למה זה משלים, מחיר, ו-+ להוספה לסל.
     מוצר שאזל לא מוצע. בסל לא מוצע מה שכבר בסל. */
  function complementsOf(skus, limit) {
    const C = window.SE_COMPLEMENTS;
    if (!C) return [];
    return C.forSkus(skus)
      .map((x) => ({ p: db.product(x.sku), why: x.why }))
      .filter((x) => x.p && canBuy(x.p))
      .slice(0, limit);
  }
  function complementCard(p, why) {
    const st = stockState(p);
    return el('article', { class: 'pcard rcard ccard' },
      UI.productMedia(p),
      el('div', { class: 'pcard-body' },
        el('p', { class: 'ccard-why' }, why),
        el('h3', { class: 'pcard-title' }, el('a', { href: `#/p/${p.sku}`, class: 'pcard-link' }, p.name)),
        el('div', { class: 'pcard-foot' },
          el('span', { class: 'price num' }, UI.money(p.price)),
          st.note ? el('span', { class: `stock-note stock-${st.kind}` }, st.label) : null)),
      el('button', {
        type: 'button', class: 'pcard-add', 'aria-label': `הוספה לסל: ${p.name}`,
        on: { click: () => addToCart(p, 1) },
      }, UI.icon('plus')));
  }
  function complementSection(items, o) {
    if (!items.length) return null;
    const track = el('ul', { class: 'rail-track', role: 'list' });
    items.forEach((x) => track.append(el('li', { class: 'rail-item' }, complementCard(x.p, x.why))));
    keepFocusInView(track);
    return el('section', { class: 'band compl', 'aria-labelledby': o.id },
      el('div', { class: 'compl-head' },
        el('h2', { id: o.id }, o.title),
        el('p', { class: 'compl-line' }, o.line)),
      track);
  }

  function promiseBand() {
    const item = (href, strong, rest) => el('li', {}, el('a', { href }, el('strong', {}, strong), el('span', {}, rest)));
    return el('section', { class: 'promise', 'aria-labelledby': 'promise-title' },
      el('div', { class: 'wrap' },
        el('h2', { id: 'promise-title', class: 'promise-title' }, 'קונים בשקט.'),
        el('ul', { class: 'promise-list', role: 'list' },
          item('#/info/shipping', 'משלוח שליח חינם', ' בכל הזמנה מ-499 ₪ ומעלה.'),
          item('#/info/returns', '14 יום לביטול עסקה', ' מיום קבלת המוצר.'),
          item('#/info/warranty', 'אחריות 12–36 חודשים', ' לפי קטגוריה, ומימוש דרכנו.'),
          item('#/info/terms', 'תשלום בעמוד סליקה מאובטח', 'אנחנו לא שומרים פרטי כרטיס.'))));
  }

  function brandsBand(all) {
    const brands = [...new Set(all.map((p) => p.brand))];
    return el('section', { class: 'band brands', 'aria-labelledby': 'brands-title' },
      el('div', { class: 'wrap' },
        el('h2', { id: 'brands-title', class: 'band-sub' }, 'המותגים בחנות'),
        el('ul', { class: 'brand-row', role: 'list' },
          brands.map((b) => el('li', {}, el('a', { href: `#/search?q=${encodeURIComponent(b)}`, dir: 'ltr' }, b))))));
  }

  /* ---------- קטגוריה ---------- */
  // v2: אחרי שינוי התצוגה (06.12) כולם מתחילים שוב מהקרוסלה, גם מי שבחר בעבר רשת
  const VIEW_KEY = 'se-view-v2';
  function savedView() {
    try { return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'spiral'; } catch (_e) { return 'spiral'; }
  }
  function viewCategory(id) {
    const cat = CAT[id];
    if (!cat) return view404();
    const all = db.products({ category: id });
    const state = catState[id] || (catState[id] = { brands: [], stock: false, sort: 'featured', view: savedView() });
    const brands = [...new Set(all.map((p) => p.brand))];
    const countEl = el('p', { class: 'result-count', role: 'status', 'aria-live': 'polite' });
    const gridHost = el('div', {});

    function apply() {
      let list = all.filter((p) => (!state.brands.length || state.brands.includes(p.brand)) && (!state.stock || p.stock > 0));
      if (state.sort === 'price-asc') list = list.slice().sort((a, b) => a.price - b.price);
      else if (state.sort === 'price-desc') list = list.slice().sort((a, b) => b.price - a.price);
      else if (state.sort === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name, 'he'));
      else list = list.slice().sort((a, b) => Number(!!b.featured) - Number(!!a.featured));
      countEl.textContent = list.length === 1 ? 'מוצר אחד' : `${list.length} מוצרים`;
      // קרוסלה צריכה לפחות שני מוצרים. עם מוצר אחד אחרי סינון מוצגת רשת
      const spiral = state.view === 'spiral' && list.length >= 2 && window.SEOrbit;
      UI.clear(gridHost).append(list.length ? (spiral ? orbitSection(list, cat.name, state) : productGrid(list, 2))
        : emptyState('אין מוצרים שמתאימים לסינון', 'אפשר להסיר חלק מהסינונים.', el('button', {
          type: 'button', class: 'btn btn-ghost',
          on: { click: () => { state.brands = []; state.stock = false; filters.querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = false; }); paintFilterCount(); apply(); } },
        }, 'ניקוי הסינון')));
    }

    const brandBox = el('fieldset', { class: 'filter-set' }, el('legend', {}, 'מותג'));
    brands.forEach((b, i) => {
      const cid = `f-brand-${i}`;
      const cb = el('input', { type: 'checkbox', id: cid, value: b, checked: state.brands.includes(b) ? true : null });
      cb.addEventListener('change', () => {
        state.brands = cb.checked ? [...state.brands, b] : state.brands.filter((x) => x !== b);
        apply();
      });
      brandBox.append(el('label', { class: 'pill', for: cid }, cb, el('span', { dir: 'ltr' }, b)));
    });
    const stockCb = el('input', { type: 'checkbox', id: 'f-stock', checked: state.stock ? true : null });
    stockCb.addEventListener('change', () => { state.stock = stockCb.checked; apply(); });
    const sortSel = el('select', { id: 'f-sort' },
      [['featured', 'מומלצים קודם'], ['price-asc', 'מחיר: מהנמוך לגבוה'], ['price-desc', 'מחיר: מהגבוה לנמוך'], ['name', 'לפי שם']]
        .map(([v, l]) => el('option', { value: v, selected: state.sort === v ? true : null }, l)));
    sortSel.addEventListener('change', () => { state.sort = sortSel.value; apply(); });
    /* תצוגה: קרוסלה (ברירת המחדל) או רשת. הבחירה נשמרת בדפדפן לכל הקטגוריות */
    const viewSeg = el('div', { class: 'seg view-seg', role: 'group', 'aria-label': 'תצוגה' });
    [['spiral', 'קרוסלה', 'orbit'], ['grid', 'רשת', 'grid']].forEach(([v, label, icon]) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(state.view === v) }, UI.icon(icon), label);
      b.addEventListener('click', () => {
        if (state.view === v) return;
        state.view = v;
        try { localStorage.setItem(VIEW_KEY, v); } catch (_e) { /* בלי אחסון: הבחירה תקפה עד הרענון */ }
        viewSeg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        apply();
      });
      viewSeg.append(b);
    });
    const filters = el('div', { class: 'filters', id: 'cat-filters', role: 'group', 'aria-label': 'סינון ומיון' },
      brands.length > 1 ? brandBox : null,
      el('label', { class: 'pill', for: 'f-stock' }, stockCb, el('span', {}, 'במלאי בלבד')),
      el('div', { class: 'sort' }, el('label', { for: 'f-sort' }, 'מיון'), sortSel));
    /* בטלפון הסינון סגור מאחורי כפתור, כדי שהמוצרים יופיעו מיד. במחשב הוא פתוח תמיד */
    const filterCount = el('span', { class: 'filter-count num' });
    const filterBtn = el('button', {
      type: 'button', class: 'btn btn-ghost filter-toggle', 'aria-expanded': 'false', 'aria-controls': 'cat-filters',
      on: { click: () => { const open = !filters.classList.contains('is-open'); filters.classList.toggle('is-open', open); filterBtn.setAttribute('aria-expanded', String(open)); } },
    }, UI.icon('filter'), 'סינון ומיון', filterCount);
    function paintFilterCount() {
      const n = state.brands.length + (state.stock ? 1 : 0) + (state.sort !== 'featured' ? 1 : 0);
      filterCount.textContent = n ? ` (${n})` : '';
    }
    [stockCb, sortSel, ...brandBox.querySelectorAll('input')].forEach((x) => x.addEventListener('change', paintFilterCount));
    paintFilterCount();

    apply();
    const node = el('div', { class: 'wrap page' },
      crumbs([['#/', 'ראשי'], [`#/c/${id}`, cat.name]]),
      pageHead(cat.name, cat.line),
      el('div', { class: 'cat-bar' }, countEl, el('div', { class: 'cat-bar-tools' }, viewSeg, filterBtn)),
      filters,
      gridHost);
    return { name: 'category', title: cat.name, node };
  }

  /* ---------- חיפוש ---------- */
  const ALIAS = {
    'אייפון': 'iphone', 'מקבוק': 'macbook', 'מק': 'mac', 'פלייסטיישן': 'playstation', 'סוני': 'sony', 'סמסונג': 'samsung',
    'אפל': 'apple', 'גלקסי': 'galaxy', 'אסוס': 'asus', 'רייזר': 'razer', 'לוגיטק': 'logitech', 'נינטנדו': 'nintendo',
    'סוויץ': 'switch', 'בוז': 'bose', 'סונוס': 'sonos', 'גרמין': 'garmin', 'קיכרון': 'keychron', 'אירפודס': 'airpods',
    'נייד': 'laptops', 'ניידים': 'laptops', 'מחשב': 'laptops', 'לפטופ': 'laptops', 'טלפון': 'phones', 'פלאפון': 'phones',
    'סמארטפון': 'phones', 'מסך': 'displays', 'מסכים': 'displays', 'טלוויזיה': 'displays', 'שעון': 'wearables',
    'מצלמה': 'cameras', 'צילום': 'cameras', 'גיימינג': 'gaming', 'קונסולה': 'gaming', 'אודיו': 'audio', 'מקלדת': 'keychron',
  };
  function norm(s) {
    return String(s || '').normalize('NFD').replace(/[֑-ׇ]/gu, '').replace(/[׳״'"]/gu, '').toLowerCase();
  }
  function searchProducts(q) {
    const tokens = norm(q).split(/\s+/u).filter(Boolean);
    if (!tokens.length) return [];
    return db.products().filter((p) => {
      const hay = norm([p.name, p.brand, p.model, p.category, (CAT[p.category] || {}).name, p.summary, (p.highlights || []).join(' ')].join(' '));
      return tokens.every((t) => hay.includes(t) || (ALIAS[t] && hay.includes(ALIAS[t])));
    });
  }
  function viewSearch(params) {
    const q = (params.get('q') || '').trim().slice(0, 80);
    document.querySelectorAll('[data-search] input').forEach((i) => { i.value = q; });
    const results = q ? searchProducts(q) : [];
    const form = el('form', { class: 'search search-page', role: 'search', 'aria-label': 'חיפוש בעמוד התוצאות' },
      el('label', { class: 'sr-only', for: 'q-page' }, 'חיפוש בחנות'),
      el('input', { id: 'q-page', name: 'q', type: 'search', value: q, placeholder: 'חיפוש מוצר, מותג או דגם', maxlength: 80, autocomplete: 'off' }),
      el('button', { class: 'btn btn-primary', type: 'submit' }, UI.icon('search'), 'חיפוש'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = form.querySelector('input').value.trim();
      if (v) location.hash = `#/search?q=${encodeURIComponent(v)}`;
    });
    let body;
    if (!q) body = emptyState('מה מחפשים?', 'אפשר לחפש לפי שם מוצר, מותג או דגם, בעברית או באנגלית.');
    else if (!results.length) {
      body = emptyState(`לא מצאנו מוצרים שמתאימים ל"${q}"`, 'נסו מילה אחרת, או עברו לפי עולם מוצר:',
        el('ul', { class: 'chip-links', role: 'list' }, CATS.map((c) => el('li', {}, el('a', { href: `#/c/${c.id}` }, c.name)))));
    } else body = productGrid(results, 2);
    const node = el('div', { class: 'wrap page' },
      pageHead(q ? `תוצאות חיפוש: ${q}` : 'חיפוש'),
      form,
      q && results.length ? el('p', { class: 'result-count', role: 'status' }, results.length === 1 ? 'נמצא מוצר אחד' : `נמצאו ${results.length} מוצרים`) : null,
      body);
    return { name: 'search', title: q ? `חיפוש: ${q}` : 'חיפוש', node };
  }

  /* ---------- מוצר ---------- */
  function viewProduct(sku) {
    const p = db.product(sku);
    if (!p) return view404();
    const cat = CAT[p.category];
    const st = stockState(p);
    const max = maxQty(p);
    const fact = keyFact(p);
    // תיבת המחיר: מחיר המוצר, משלוח לפי השיטה שנבחרה, וסה"כ כולל משלוח. מתעדכנת עם הכמות ועם השיטה
    let shipId = shipPref();
    const shipSeg = el('div', { class: 'seg ship-seg', role: 'group', 'aria-labelledby': 'ship-calc-label' });
    const priceLines = el('dl', { class: 'totals price-lines' });
    const shipNote = el('p', { class: 'ship-note' });
    const live = el('p', { class: 'sr-only', 'aria-live': 'polite' });
    let qty = null;
    function paintPrice(announce) {
      const q = qty ? qty.get() : 1;
      const m = SHIP.find((x) => x.id === shipId) || COURIER;
      const sub = p.price * q;
      const ship = shipCost(m, sub);
      UI.clear(priceLines).append(
        el('div', {}, el('dt', {}, q > 1 ? `מחיר המוצר × ${q}` : 'מחיר המוצר'), el('dd', { class: 'num' }, UI.money(sub))),
        el('div', {}, el('dt', {}, `משלוח: ${m.name}`), el('dd', { class: 'num' }, ship === 0 ? 'חינם' : UI.money(ship))),
        el('div', { class: 'grand' }, el('dt', {}, 'סה"כ כולל משלוח'), el('dd', { class: 'num' }, UI.money(sub + ship))));
      shipNote.textContent = `זמן אספקה: ${m.eta}.${m.freeAbove && ship > 0 ? ` חינם בהזמנה מ-${FREE_FROM} ₪.` : ''}`;
      shipSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ship === shipId)));
      if (announce) live.textContent = `סה"כ כולל משלוח: ${UI.money(sub + ship)}`;
    }
    SHIP.forEach((m) => shipSeg.append(el('button', {
      type: 'button', dataset: { ship: m.id }, 'aria-pressed': String(m.id === shipId),
      on: { click: () => { shipId = m.id; setShipPref(m.id); paintPrice(true); } },
    }, SHIP_SHORT[m.id] || m.name)));
    qty = qtyStepper({ id: 'qty', value: 1, max: max || 1, label: 'כמות', onChange: () => paintPrice(true) });
    paintPrice(false);
    const orderBtn = canBuy(p) ? el('button', {
      type: 'button', class: 'btn btn-ghost btn-lg btn-block',
      on: { click: () => orderNow(p, qty.get()) },
    }, 'הזמנה עכשיו', UI.icon('arrow')) : null;
    const add = el('button', {
      type: 'button', class: 'btn btn-primary btn-lg btn-block', disabled: canBuy(p) ? null : true,
      on: { click: () => addToCart(p, qty.get()) },
    }, UI.icon('cart'), p.preorder && p.stock <= 0 ? 'הזמנה מוקדמת' : canBuy(p) ? 'הוספה לסל' : 'אזל מהמלאי');

    const assure = el('ul', { class: 'assure', role: 'list' },
      el('li', {}, UI.icon('truck'), el('span', {}, el('strong', {}, 'משלוח'), ` שליח חינם מ-${FREE_FROM} ₪ ומעלה, 1–6 ימי עסקים לפי אזור. אקספרס ליום העסקים הבא באזור המרכז, בהזמנה עד 14:00.`)),
      el('li', {}, UI.icon('shield'), el('span', {}, el('strong', {}, `אחריות ${p.warranty} חודשים`), ' מיום הרכישה, לפי החשבונית.')),
      el('li', {}, UI.icon('return'), p.inEar
        ? el('span', {}, el('strong', {}, 'החזרות.'), ' אוזניות תוך-אוזן שנפתחו אינן ניתנות להחזרה בחרטה. בפגם: החלפה, תיקון או החזר מלא.')
        : el('span', {}, el('strong', {}, '14 יום'), ' לביטול עסקה מיום קבלת המוצר.')),
      p.preorder ? el('li', {}, UI.icon('box'), el('span', {}, el('strong', {}, 'הזמנה מוקדמת.'), ' נציג יתאם איתך מועד אספקה משוער אחרי ההזמנה.')) : null);

    const specs = el('dl', { class: 'specs' });
    (p.specs || []).forEach(([k, v]) => specs.append(el('div', {}, el('dt', {}, k), el('dd', {}, v))));
    specs.append(el('div', {}, el('dt', {}, 'אחריות'), el('dd', {}, `${p.warranty} חודשים`)));
    specs.append(el('div', {}, el('dt', {}, 'מק"ט'), el('dd', {}, ltr(p.sku))));

    let related = db.products({ category: p.category }).filter((x) => x.sku !== p.sku);
    if (related.length < 3) related = related.concat(db.products().filter((x) => x.featured && x.sku !== p.sku && x.category !== p.category)).slice(0, 4);
    related = related.slice(0, 4);

    const node = el('div', { class: 'wrap page pdp-page' },
      crumbs([['#/', 'ראשי'], [`#/c/${p.category}`, cat ? cat.name : ''], [`#/p/${p.sku}`, p.name]]),
      el('div', { class: 'pdp' },
        el('div', { class: 'pdp-media' }, UI.productMedia(p, { size: 'pdp', eager: true, alt: p.name })),
        el('div', { class: 'pdp-info' },
          el('p', { class: 'pdp-brand', dir: 'ltr' }, p.brand),
          el('h1', { tabindex: '-1', 'data-focus': '', class: 'pdp-title' }, p.name),
          el('p', { class: 'pdp-model', dir: 'ltr' }, p.model),
          el('p', { class: 'pdp-summary' }, p.summary),
          el('div', { class: 'pdp-buy' },
            el('p', { class: 'pdp-price' }, el('span', { class: 'num' }, UI.money(p.price)), el('span', { class: 'vat' }, 'כולל מע"מ')),
            el('div', { class: 'pdp-keyrow' },
              UI.chip(st.kind, st.label),
              fact ? el('p', { class: 'pdp-fact' }, el('span', { class: 'pdp-fact-k' }, fact.label), el('span', { class: 'pdp-fact-v' }, fact.value)) : null),
            el('div', { class: 'ship-calc' },
              el('p', { class: 'ship-calc-label', id: 'ship-calc-label' }, 'משלוח'),
              shipSeg,
              priceLines,
              shipNote,
              live),
            canBuy(p) ? el('div', { class: 'buy-row' }, qty.node, add) : add,
            orderBtn),
          assure,
          el('nav', { class: 'pdp-policies', 'aria-label': 'מדיניות החנות' },
            el('p', { class: 'pdp-policies-title' }, 'לפני שקונים'),
            el('ul', { class: 'link-row', role: 'list' },
              [['#/info/shipping', 'משלוחים'], ['#/info/returns', 'החזרות וביטולים'], ['#/info/warranty', 'אחריות'], ['#/info/terms', 'תקנון ותנאי שימוש'], ['#/info/privacy', 'פרטיות']]
                .map(([h, l]) => el('li', {}, el('a', { href: h }, l))))),
          el('p', { class: 'pdp-ask' }, el('a', { href: db.session.customer() ? `#/account/support?type=question` : '#/info/contact' }, UI.icon('chat'), 'שאלה על המוצר? כתבו לנו')))),
      el('section', { class: 'pdp-more', 'aria-labelledby': 'hl-title' },
        el('div', { class: 'pdp-cols' },
          el('div', {},
            el('h2', { id: 'hl-title' }, 'בקצרה'),
            el('ul', { class: 'highlights', role: 'list' }, (p.highlights || []).map((h) => el('li', {}, UI.icon('check'), el('span', {}, h))))),
          el('div', {},
            el('h2', {}, 'מפרט'),
            specs,
            el('p', { class: 'fine' }, 'המפרט לפי נתוני היצרן. התמונות להמחשה.')))),
      complementSection(complementsOf([p.sku], 4), {
        id: 'compl-title', title: 'משלים את הקנייה', line: 'מה עוד שימושי לצרף.',
      }),
      related.length ? el('section', { class: 'band related', 'aria-labelledby': 'rel-title' },
        el('div', { class: 'band-head' }, el('h2', { id: 'rel-title' }, 'אולי יתאים לך גם')),
        productGrid(related, 3)) : null);
    return { name: 'product', title: p.name, node };
  }

  /* ---------- סל ---------- */
  function freeShipNote(subtotal) {
    const left = FREE_FROM - subtotal;
    const pct = Math.max(0, Math.min(100, Math.round((subtotal / FREE_FROM) * 100)));
    return el('div', { class: 'freeship' },
      el('p', {}, left > 0 ? `עוד ${UI.money(left)} למשלוח שליח חינם` : 'משלוח השליח עלינו'),
      el('progress', { max: 100, value: pct, 'aria-label': 'התקדמות למשלוח חינם' }));
  }
  function totalsList(t, opts) {
    const o = opts || {};
    return el('dl', { class: 'totals' },
      el('div', {}, el('dt', {}, 'סכום ביניים'), el('dd', { class: 'num' }, UI.money(t.subtotal))),
      el('div', {}, el('dt', {}, o.shipLabel || 'משלוח'), el('dd', { class: 'num' }, t.shipping === 0 ? 'חינם' : UI.money(t.shipping))),
      el('div', { class: 'grand' }, el('dt', {}, 'סה"כ לתשלום'), el('dd', { class: 'num' }, UI.money(t.total))),
      el('div', { class: 'vatline' }, el('dt', {}, 'מתוכו מע"מ 18%'), el('dd', { class: 'num' }, UI.money2(t.vat))));
  }
  function viewCart() {
    const s = db.cart.summary('courier');
    if (!s.lines.length) {
      return {
        name: 'cart', title: 'סל הקניות',
        node: el('div', { class: 'wrap page' }, pageHead('סל הקניות'),
          emptyState('הסל ריק', 'כל מה שתוסיפו יחכה כאן.', el('a', { class: 'btn btn-primary', href: '#/' }, 'לחנות'))),
      };
    }
    const list = el('ul', { class: 'cart-lines', role: 'list' });
    s.lines.forEach((l) => {
      const p = db.product(l.sku);
      const stepper = qtyStepper({
        id: `q-${l.sku}`, value: l.qty, max: maxQty(p) || l.qty, label: `כמות של ${l.name}`, key: `q-${l.sku}`,
        onChange: (v) => { db.cart.setQty(l.sku, v); },
      });
      const remove = el('button', { type: 'button', class: 'icon-btn line-remove', 'aria-label': `הסרה מהסל: ${l.name}` }, UI.icon('trash'));
      remove.addEventListener('click', () => {
        const qtyWas = l.qty;
        db.cart.remove(l.sku);
        UI.toast(`${l.name} הוסר מהסל`, { kind: 'warn', action: { label: 'בטל', run: () => { db.cart.add(l.sku, qtyWas); } } });
        const head = main.querySelector('[data-focus]');
        if (head) head.focus({ preventScroll: true });
      });
      list.append(el('li', { class: 'cart-line' },
        el('a', { class: 'line-media', href: `#/p/${l.sku}`, tabindex: '-1', 'aria-hidden': 'true' }, UI.productMedia(p, { size: 'thumb' })),
        el('div', { class: 'line-info' },
          el('p', { class: 'pcard-brand', dir: 'ltr' }, l.brand),
          el('h2', { class: 'line-title' }, el('a', { href: `#/p/${l.sku}` }, l.name)),
          el('p', { class: 'line-unit' }, `${UI.money(l.price)} ליחידה`),
          l.preorder ? UI.chip('warn', 'הזמנה מוקדמת') : null,
          l.inEar ? el('p', { class: 'fine' }, 'אוזניות תוך-אוזן שנפתחו אינן ניתנות להחזרה בחרטה.') : null),
        el('div', { class: 'line-qty' }, stepper.node),
        el('p', { class: 'line-total num' }, UI.money(l.price * l.qty)),
        remove));
    });
    const summary = el('aside', { class: 'summary glass', 'aria-labelledby': 'sum-title' },
      el('h2', { id: 'sum-title' }, 'סיכום'),
      freeShipNote(s.subtotal),
      totalsList(s, { shipLabel: 'משלוח שליח (משוער)' }),
      el('p', { class: 'fine' }, 'את שיטת המשלוח בוחרים בקופה.'),
      el('a', { class: 'btn btn-primary btn-lg btn-block', href: '#/checkout' }, 'להמשך לקופה', UI.icon('arrow')),
      el('a', { class: 'link-quiet', href: '#/' }, 'להמשך קנייה'));
    return {
      name: 'cart', title: 'סל הקניות',
      node: el('div', { class: 'wrap page' }, pageHead('סל הקניות', `${s.lines.reduce((n, l) => n + l.qty, 0)} פריטים`),
        el('div', { class: 'cart-layout' }, list, summary),
        complementSection(complementsOf(s.lines.map((l) => l.sku), 4), {
          id: 'cart-compl-title', title: 'כדאי להוסיף להזמנה', line: 'מוצרים שמשלימים את מה שכבר בסל.',
        })),
    };
  }

  /* ---------- קופה ---------- */
  function viewCheckout() {
    const first = db.cart.summary('courier');
    if (!first.lines.length) {
      return {
        name: 'checkout', title: 'קופה',
        node: el('div', { class: 'wrap page' }, pageHead('קופה'),
          emptyState('אין מה לשלם עדיין', 'הסל ריק. נחזור לכאן אחרי שתבחרו מוצרים.', el('a', { class: 'btn btn-primary', href: '#/' }, 'לחנות'))),
      };
    }
    const me = db.session.customer();
    const requestId = uid();
    let busy = false;

    const errorBox = el('div', { class: 'error-summary', role: 'alert', tabindex: '-1', hidden: true });
    const form = el('form', { class: 'checkout-form', novalidate: true, 'aria-labelledby': 'co-title' });

    const contact = el('fieldset', { class: 'co-sec' }, el('legend', {}, el('span', { class: 'step-no' }, '1'), 'פרטי קשר'),
      el('div', { class: 'form-grid' },
        UI.field({ id: 'co-name', name: 'name', label: 'שם מלא', autocomplete: 'name', value: me ? me.name : undefined }),
        UI.field({ id: 'co-email', name: 'email', label: 'מייל', type: 'email', dir: 'ltr', autocomplete: 'email', inputmode: 'email', value: me ? me.email : undefined, help: 'אליו יגיעו עדכוני ההזמנה. איתו נכנסים לאזור האישי.' }),
        UI.field({ id: 'co-phone', name: 'phone', label: 'טלפון נייד', type: 'tel', dir: 'ltr', autocomplete: 'tel', inputmode: 'tel', value: me ? me.phone : undefined, help: 'לתיאום המשלוח עם השליח.' }),
        UI.field({ id: 'co-company', name: 'company', label: 'שם חברה', optional: true, autocomplete: 'organization', value: me && me.company ? me.company : undefined, help: 'אם צריך חשבונית על שם עסק.' }),
        me ? null : UI.passwordField({ id: 'co-pass', name: 'password', label: 'סיסמה לאזור האישי', optional: true, autocomplete: 'new-password', help: 'לפחות 8 תווים. עם המייל והסיסמה נכנסים לאזור האישי. אם כבר יש לך חשבון, הסיסמה הקיימת נשארת.' })));

    const shipChoice = el('div', { class: 'choice' });
    const prefShip = shipPref();
    SHIP.forEach((m) => {
      const free = m.freeAbove && first.subtotal >= FREE_FROM;
      const input = el('input', { type: 'radio', name: 'ship', id: `ship-${m.id}`, value: m.id, checked: m.id === prefShip ? true : null });
      shipChoice.append(el('label', { class: 'choice-opt', for: `ship-${m.id}` },
        input, el('span', { class: 'opt-name' }, m.name),
        el('span', { class: 'opt-price num' }, free ? 'חינם' : UI.money(m.price)),
        el('small', {}, m.eta, m.freeAbove ? ` · חינם מ-${FREE_FROM} ₪ ומעלה` : '')));
    });
    const streetField = UI.field({ id: 'co-street', name: 'street', label: 'רחוב, מספר בית ודירה', autocomplete: 'street-address' });
    const shipping = el('fieldset', { class: 'co-sec' }, el('legend', {}, el('span', { class: 'step-no' }, '2'), 'משלוח'),
      el('div', { class: 'field', role: 'radiogroup', 'aria-label': 'שיטת משלוח' }, shipChoice, el('p', { class: 'err', id: 'ship-courier-err' })),
      el('div', { class: 'form-grid' },
        UI.field({ id: 'co-city', name: 'city', label: 'עיר', autocomplete: 'address-level2', value: me ? me.city : undefined }),
        streetField,
        UI.field({ id: 'co-notes', name: 'notes', label: 'הערה לשליח', optional: true, type: 'textarea', rows: 2, maxlength: 300, wide: true })));
    const lockerHelp = el('p', { class: 'fine', hidden: true }, 'נקודת האיסוף הקרובה לעיר שכתבת תופיע בהודעת המשלוח.');
    streetField.after(lockerHelp);

    const payNote = el('p', { class: 'pay-note' });
    const payChoice = el('div', { class: 'choice' });
    PAY.forEach((m, i) => {
      payChoice.append(el('label', { class: 'choice-opt', for: `pay-${m.id}` },
        el('input', { type: 'radio', name: 'pay', id: `pay-${m.id}`, value: m.id, checked: i === 0 ? true : null }),
        el('span', { class: 'opt-name' }, m.name),
        el('span', {}),
        el('small', {}, m.note)));
    });
    // תשלומים: רק בכרטיס. המספר נשלח לספק, והסכום עצמו נלקח מההזמנה השמורה
    const instMax = db.installmentsMax();
    const instSelect = el('select', { id: 'co-inst', name: 'installments', 'aria-describedby': 'co-inst-help co-inst-err' });
    const instField = el('div', { class: 'field inst-field' },
      el('label', { for: 'co-inst' }, 'מספר תשלומים'),
      instSelect,
      el('p', { class: 'help', id: 'co-inst-help' }, installmentsRule()),
      el('p', { class: 'err', id: 'co-inst-err' }));
    // המספר המרבי תלוי בסכום ההזמנה (עד 12, ומעל 2,000 ₪ עד 36). אין ריבית
    function fillInstallments(total) {
      const was = instSelect.value || '1';
      const max = db.installmentsMax(total);
      UI.clear(instSelect);
      for (let n = 1; n <= max; n += 1) {
        instSelect.append(el('option', { value: String(n) }, n === 1 ? `תשלום אחד · ${UI.money(total)}` : `${n} תשלומים ללא ריבית · כ-${UI.money(total / n)} לתשלום`));
      }
      instSelect.value = Number(was) <= max ? was : '1';
    }
    const payment = el('fieldset', { class: 'co-sec' }, el('legend', {}, el('span', { class: 'step-no' }, '3'), 'תשלום'),
      el('div', { class: 'field', role: 'radiogroup', 'aria-label': 'אמצעי תשלום' }, payChoice, el('p', { class: 'err', id: 'pay-card-err' })),
      instMax > 1 ? instField : null,
      el('div', { class: 'secure' }, UI.icon('lock'), payNote));

    const marketing = el('div', { class: 'field' }, el('label', { class: 'check', for: 'co-marketing' },
      el('input', { type: 'checkbox', id: 'co-marketing', name: 'marketing' }),
      el('span', {}, 'אשמח לקבל במייל עדכונים על מוצרים חדשים ומבצעים. אפשר להפסיק בכל רגע מהאזור האישי.')));
    const terms = el('div', { class: 'field' },
      el('label', { class: 'check', for: 'co-terms' },
        el('input', { type: 'checkbox', id: 'co-terms', name: 'terms', 'aria-describedby': 'co-terms-err' }),
        el('span', {}, 'קראתי ואני מסכים/ה ל', el('a', { href: '#/info/terms' }, 'תקנון ותנאי השימוש'), ' ול', el('a', { href: '#/info/returns' }, 'מדיניות הביטולים'), '.')),
      el('p', { class: 'err', id: 'co-terms-err' }));
    const privacy = el('p', { class: 'privacy-note', id: 'co-privacy' },
      'אנחנו משתמשים בפרטים רק כדי לספק את ההזמנה, להפיק חשבונית ולתת שירות. חברת השילוח מקבלת רק שם, טלפון וכתובת. דיוור נשלח רק אם סימנת הסכמה. ',
      el('a', { href: '#/info/privacy' }, 'מדיניות הפרטיות'));
    const submit = el('button', { type: 'submit', class: 'btn btn-primary btn-lg btn-block', 'aria-describedby': 'co-privacy' });
    const confirm = el('fieldset', { class: 'co-sec' }, el('legend', {}, el('span', { class: 'step-no' }, '4'), 'אישור'),
      marketing, terms, privacy, submit);

    form.append(errorBox, contact, shipping, payment, confirm);

    const sumHost = el('div', { class: 'sum-host' });
    function selected(name) { const r = form.querySelector(`input[name="${name}"]:checked`); return r ? r.value : ''; }
    function refresh() {
      const method = selected('ship') || 'courier';
      const payMethod = selected('pay');
      const s = db.cart.summary(method);
      if (!s.lines.length) return;
      UI.clear(sumHost).append(
        el('ul', { class: 'mini-lines', role: 'list' }, s.lines.map((l) => el('li', {},
          el('span', { class: 'mini-qty num' }, `${l.qty}×`),
          el('span', { class: 'mini-name' }, l.name),
          el('span', { class: 'num' }, UI.money(l.price * l.qty))))),
        totalsList(s, { shipLabel: shipName(method) }));
      const online = ONLINE_PAY.has(payMethod);
      submit.textContent = '';
      submit.append(UI.icon('lock'), `${online ? 'להמשך לתשלום' : 'ביצוע הזמנה'} · ${UI.money(s.total)}`);
      fillInstallments(s.total);
      instField.hidden = payMethod !== 'card';
      payNote.textContent = {
        card: 'אין כאן שדות כרטיס. בלחיצה על "להמשך לתשלום" עוברים לעמוד של ספק הסליקה, ושם משלמים. אנחנו לא רואים ולא שומרים את פרטי הכרטיס.',
        bit: 'בלחיצה על "להמשך לתשלום" עוברים לעמוד של ספק הסליקה, ומאשרים שם את התשלום ב-Bit.',
        wallet: 'בלחיצה על "להמשך לתשלום" עוברים לעמוד של ספק הסליקה, ומאשרים שם ב-Apple Pay או ב-Google Pay.',
        bank: 'אחרי ההזמנה נציג ישלח אליך במייל את פרטי החשבון. ההזמנה יוצאת אחרי שההעברה נקלטת ואושרה אצלנו.',
      }[payMethod] || '';
      const locker = selected('ship') === 'locker';
      streetField.hidden = locker;
      lockerHelp.hidden = !locker;
    }
    checkoutRefresh = refresh;
    form.addEventListener('change', (e) => {
      if (e.target.name === 'ship') setShipPref(e.target.value);
      if (e.target.name === 'ship' || e.target.name === 'pay') refresh();
    });

    function unlock() { busy = false; submit.disabled = false; submit.removeAttribute('aria-busy'); }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      const fd = new FormData(form);
      // סיסמה (לא חובה): בודקים אורך, ושומרים רק טביעה שלה. הסיסמה עצמה לא נשמרת
      const password = String(fd.get('password') || '');
      let cred;
      if (password) {
        const problem = window.AuthCore ? window.AuthCore.passwordProblem(password) : 'הכניסה עם סיסמה לא זמינה בדפדפן הזה';
        if (problem) {
          unlock();
          errorBox.hidden = false;
          errorBox.textContent = 'צריך לתקן שדה אחד לפני ששולחים.';
          UI.showErrors(form, { password: `נא לבחור ${problem}, או להשאיר ריק` }, { password: 'co-pass' });
          return;
        }
        cred = await window.AuthCore.makeCredential(password);
      }
      const input = {
        requestId,
        name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone'), company: fd.get('company'),
        city: fd.get('city'), street: selected('ship') === 'locker' ? '' : fd.get('street'), notes: fd.get('notes'),
        shippingMethod: selected('ship'), paymentMethod: selected('pay'),
        installments: selected('pay') === 'card' && instMax > 1 ? Number(instSelect.value) || 1 : undefined,
        marketing: fd.get('marketing') === 'on', acceptTerms: fd.get('terms') === 'on', cred,
      };
      const r = mutate(() => db.placeOrder(input));
      if (!r.ok) {
        unlock();
        const errs = Object.assign({}, r.errors);
        if (errs.lines) { UI.toast(errs.lines, { kind: 'bad', action: { label: 'לסל', run: () => { location.hash = '#/cart'; } } }); delete errs.lines; }
        const n = Object.keys(errs).length;
        errorBox.hidden = n === 0;
        errorBox.textContent = n === 1 ? 'צריך לתקן שדה אחד לפני ששולחים.' : `צריך לתקן ${n} שדות לפני ששולחים.`;
        UI.showErrors(form, errs, {
          name: 'co-name', email: 'co-email', phone: 'co-phone', city: 'co-city', street: 'co-street',
          shippingMethod: 'ship-courier', paymentMethod: 'pay-card', installments: 'co-inst', acceptTerms: 'co-terms', password: 'co-pass',
        });
        return;
      }
      // כניסה אוטומטית רק לחשבון שנפתח בהזמנה הזאת. לחשבון קיים נכנסים עם סיסמה
      mutate(() => db.session.signInAfterOrder(requestId));
      updateAccountLink();
      updateCartBadge();
      // n8n: שולחים את ההזמנה ל-WF13 (order.create). לפני מעבר לדף הספק מחכים לתשובה (עד מגבלת הזמן),
      // כי המעבר מבטל בקשה פתוחה. תקלה לא עוצרת את הקנייה: עמוד התודה מנסה שוב
      const sent = sync && sync.track(r.order.id) ? sync.syncOrder(r.order.id).catch(() => null) : Promise.resolve(null);
      if (!ONLINE_PAY.has(r.order.payment.method)) { location.hash = `#/thanks/${r.order.id}`; return; }
      // ההזמנה נשמרה. עכשיו פותחים את דף הספק. אם זה לא הצליח, עמוד התודה מציג כפתור "לתשלום"
      sent.then(() => goToPayment(r.order.id, submit)).then((moved) => { if (!moved) location.hash = `#/thanks/${r.order.id}`; });
    });

    refresh();
    const node = el('div', { class: 'wrap page' },
      crumbs([['#/cart', 'סל הקניות'], ['#/checkout', 'קופה']]),
      el('header', { class: 'page-head' }, el('h1', { id: 'co-title', tabindex: '-1', 'data-focus': '' }, 'קופה'),
        me ? null : el('p', { class: 'page-sub' }, 'כבר הזמנת אצלנו? ', el('a', { href: '#/account' }, 'כניסה לאזור האישי'), ' ממלאת את הפרטים.')),
      el('div', { class: 'co-layout' }, form,
        el('aside', { class: 'summary glass', 'aria-labelledby': 'co-sum' }, el('h2', { id: 'co-sum' }, 'ההזמנה שלך'), sumHost,
          el('p', { class: 'fine' }, el('a', { href: '#/cart' }, 'עריכת הסל')),
          el('nav', { class: 'co-policies', 'aria-label': 'מדיניות החנות' },
            el('ul', { class: 'link-row', role: 'list' },
              [['#/info/shipping', 'משלוחים'], ['#/info/returns', 'החזרות וביטולים'], ['#/info/warranty', 'אחריות'], ['#/info/terms', 'תקנון']]
                .map(([h, l]) => el('li', {}, el('a', { href: h }, l))))))));
    return { name: 'checkout', title: 'קופה', node };
  }

  /* מצב ההעברה למערכת ההזמנות (WF13). מוצג רק כשההזמנה נרשמה לסנכרון, כלומר כשהיה חיבור.
     השורה מתעדכנת כשהתשובה מגיעה. אין כאן "הצלחה" בלי תשובה אמיתית מהשרת */
  function syncStatus(o) {
    if (!sync || !api || !api.isConfigured()) return null;
    const first = window.AierpApi.describeSync(sync.entry(o.id), o);
    if (!first) return null;
    const box = el('p', { class: `sync-state sync-${first.kind}`, role: 'status' }, first.text);
    sync.syncOrder(o.id).then((e) => {
      const d = window.AierpApi.describeSync(e, db.order(o.id));
      if (!d || !box.isConnected || box.textContent === d.text) return;
      box.className = `sync-state sync-${d.kind}`;
      box.textContent = d.text;
    }).catch(() => {});
    return box;
  }

  /* ---------- תודה ---------- */
  function viewThanks(id) {
    const o = db.order(id);
    const me = db.session.customer();
    if (!o || !me || o.customerId !== me.id) {
      return {
        name: 'thanks', title: 'ההזמנה התקבלה',
        node: el('div', { class: 'wrap page' }, pageHead('ההזמנה התקבלה'),
          emptyState('את פרטי ההזמנה אפשר לראות באזור האישי', null, el('a', { class: 'btn btn-primary', href: '#/account' }, 'לאזור האישי'))),
      };
    }
    // עמוד התודה רק מציג. את מצב התשלום קובעים הודעת הספק או הצוות, לא החזרה לעמוד הזה
    const ps = payState(o);
    const paid = o.payment.status === 'paid';
    const bank = o.payment.method === 'bank';
    const later = 'ההזמנה תיארז ותצא אליך. מספר המעקב יופיע באזור האישי.';
    let steps;
    if (paid) steps = ['התשלום אושר והחשבונית הופקה. היא מחכה לך באזור האישי.', later];
    else if (o.status === 'cancelled') steps = ['ההזמנה בוטלה ולא בוצע חיוב. אם זו טעות, אפשר לפנות לשירות מהאזור האישי.'];
    else if (bank) steps = ['נציג ישלח אליך במייל את פרטי החשבון להעברה.', `בהעברה כתבו את מספר ההזמנה ${o.id}. כשההעברה נקלטת, הצוות מאשר אותה ומפיק חשבונית.`, later];
    else steps = ['משלמים בעמוד של ספק הסליקה. אנחנו לא רואים ולא שומרים את פרטי הכרטיס.', 'אחרי שהספק מאשר את התשלום, תופק חשבונית והיא תופיע באזור האישי.', later];
    const title = paid ? `תודה, ${firstName(me.name)}. התשלום התקבל.`
      : bank ? `תודה, ${firstName(me.name)}. ההזמנה התקבלה.`
        : o.status === 'cancelled' ? 'ההזמנה בוטלה' : `${firstName(me.name)}, ההזמנה שמורה וממתינה לתשלום.`;
    const pre = o.lines.some((l) => l.preorder);
    const statusBox = paid || bank ? null : el('div', { class: `pay-state pay-state-${ps.kind}`, role: 'status' },
      el('p', { class: 'pay-state-title' }, ps.title),
      ps.text ? el('p', {}, ps.text) : null,
      ps.action ? payButton(o, ps.action) : null);
    const syncBox = syncStatus(o);
    const node = el('div', { class: 'wrap page thanks' },
      el('div', { class: `thanks-head${paid || bank ? '' : ' is-pending'}` },
        el('span', { class: 'thanks-mark', 'aria-hidden': 'true' }, UI.icon(paid || bank ? 'check' : 'lock')),
        el('h1', { tabindex: '-1', 'data-focus': '' }, title),
        el('p', { class: 'order-no' }, 'מספר הזמנה ', ltr(o.id, 'mono'))),
      el('div', { class: 'thanks-grid' },
        el('section', { class: 'card', 'aria-labelledby': 'next-title' },
          statusBox,
          syncBox,
          el('h2', { id: 'next-title' }, 'מה קורה עכשיו'),
          el('ol', { class: 'next-steps' }, steps.map((t) => el('li', {}, t))),
          pre ? el('p', { class: 'fine' }, 'יש בהזמנה פריט בהזמנה מוקדמת. נציג יתאם איתך מועד אספקה.') : null,
          el('div', { class: 'thanks-cta' },
            el('a', { class: `btn ${statusBox && ps.action ? 'btn-ghost' : 'btn-primary'}`, href: `#/account/orders/${o.id}` }, 'מעקב אחרי ההזמנה'),
            el('a', { class: 'btn btn-ghost', href: '#/' }, 'להמשך קנייה'))),
        el('aside', { class: 'card', 'aria-labelledby': 'ty-sum' },
          el('h2', { id: 'ty-sum' }, 'סיכום'),
          el('ul', { class: 'mini-lines', role: 'list' }, o.lines.map((l) => el('li', {},
            el('span', { class: 'mini-qty num' }, `${l.qty}×`), el('span', { class: 'mini-name' }, l.name), el('span', { class: 'num' }, UI.money(l.price * l.qty))))),
          totalsList(o, { shipLabel: shipName(o.delivery.method) }),
          el('p', { class: 'fine' }, `תשלום: ${payLine(o.payment)} · משלוח ל${o.delivery.city}`))));
    return { name: 'thanks', title: paid ? 'התשלום התקבל' : 'תודה על ההזמנה', node };
  }

  /* ---------- אזור אישי ---------- */
  function accountShell(me, active, title, content, sub) {
    const tab = (href, key, label) => el('a', { href, class: 'acc-tab', 'aria-current': active === key ? 'page' : null }, label);
    return el('div', { class: 'wrap page account' },
      el('header', { class: 'page-head acc-head' },
        el('p', { class: 'acc-hello' }, `שלום, ${firstName(me.name)}`),
        el('h1', { tabindex: '-1', 'data-focus': '' }, title),
        sub ? el('p', { class: 'page-sub' }, sub) : null),
      el('nav', { class: 'acc-tabs', 'aria-label': 'האזור האישי' },
        tab('#/account', 'orders', 'ההזמנות שלי'),
        tab('#/account/support', 'support', 'שירות ופניות'),
        tab('#/account/profile', 'profile', 'הפרטים שלי')),
      content);
  }

  // כניסה מהירה כלקוחת דוגמה (לבודקי הפרויקט). ממלאת את הטופס ושולחת אותו, כמו כניסה רגילה
  function demoCustomerBox(form) {
    const d = window.SE_DEMO_LOGINS && window.SE_DEMO_LOGINS.customer;
    if (!d) return null;
    return el('div', { class: 'demo-wrap' },
      el('section', { class: 'demo-box', 'aria-labelledby': 'demo-title' },
        el('h2', { id: 'demo-title', class: 'demo-title' }, 'כניסה להדגמה'),
        el('p', { class: 'demo-lede' }, 'נכנסים בלחיצה אחת כלקוחת דוגמה.'),
        el('button', {
          type: 'button', class: 'btn btn-ghost btn-block demo-btn',
          on: { click: () => { form.querySelector('#si-email').value = d.email; form.querySelector('#si-pass').value = d.password; form.requestSubmit(); } },
        }, el('span', { class: 'demo-name' }, d.label), el('span', { class: 'demo-about' }, d.about))),
      el('p', { class: 'signin-or' }, el('span', {}, 'או כניסה עם מייל וסיסמה')));
  }

  function viewSignIn() {
    const formErr = el('p', { class: 'form-err', id: 'si-err', role: 'alert' });
    const submit = el('button', { type: 'submit', class: 'btn btn-primary btn-lg btn-block' }, 'כניסה');
    const form = el('form', { class: 'signin-form', novalidate: true, 'aria-describedby': 'si-err' },
      formErr,
      UI.field({ id: 'si-email', name: 'email', label: 'מייל', type: 'email', dir: 'ltr', autocomplete: 'username', inputmode: 'email' }),
      UI.passwordField({ id: 'si-pass', name: 'password', label: 'סיסמה', autocomplete: 'current-password' }),
      submit);
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      formErr.textContent = '';
      const r = await mutateAsync(() => db.session.signIn(form.querySelector('#si-email').value, form.querySelector('#si-pass').value));
      busy = false;
      submit.disabled = false;
      submit.removeAttribute('aria-busy');
      if (!r.ok) {
        if (r.field) { UI.showErrors(form, { [r.field]: r.error }, { email: 'si-email', password: 'si-pass' }); return; }
        UI.showErrors(form, {}, {});
        formErr.textContent = r.error;
        form.querySelector('#si-pass').value = '';
        form.querySelector('#si-pass').focus();
        return;
      }
      updateAccountLink();
      UI.toast(`שלום, ${firstName(r.customer.name)}`);
      route({ focus: true });
    });
    const node = el('div', { class: 'wrap page signin' },
      el('div', { class: 'signin-card card' },
        el('h1', { tabindex: '-1', 'data-focus': '' }, 'האזור האישי'),
        el('p', { class: 'page-sub' }, 'נכנסים עם המייל שבו הזמנתם והסיסמה שבחרתם בקופה. החשבון נפתח בהזמנה הראשונה.'),
        demoCustomerBox(form),
        form),
      el('ul', { class: 'signin-perks', role: 'list' },
        el('li', {}, UI.icon('truck'), 'מעקב אחרי הזמנות ומשלוחים'),
        el('li', {}, UI.icon('doc'), 'חשבוניות לכל הזמנה'),
        el('li', {}, UI.icon('return'), 'החזרות וקריאות שירות'),
        el('li', {}, UI.icon('download'), 'הורדת המידע שלך')));
    return { name: 'account', title: 'כניסה לאזור האישי', node };
  }

  function stepper(o) {
    if (o.status === 'cancelled') {
      return el('p', { class: 'order-flag flag-bad' }, 'ההזמנה בוטלה', o.note ? `. ${o.note}` : '.');
    }
    const reached = new Set(o.timeline.map((e) => e.status));
    const lastFlow = FLOW.filter((s) => reached.has(s)).pop();
    const ol = el('ol', { class: 'stepper', 'aria-label': 'שלבי ההזמנה' });
    FLOW.forEach((s) => {
      const done = reached.has(s);
      const cur = s === lastFlow;
      ol.append(el('li', { class: `${done ? 'done' : ''}${cur ? ' current' : ''}`, 'aria-current': cur ? 'step' : null },
        el('span', { class: 'dot', 'aria-hidden': 'true' }),
        el('span', { class: 'step-label' }, STATUS[s].short),
        el('span', { class: 'sr-only' }, done ? (cur ? ' (השלב הנוכחי)' : ' (הושלם)') : ' (עוד לא)')));
    });
    const wrap = el('div', { class: 'stepper-wrap' }, ol);
    if (o.status === 'return_requested') wrap.append(el('p', { class: 'order-flag flag-warn' }, 'בקשת ההחזרה בטיפול.'));
    if (o.status === 'refunded') wrap.append(el('p', { class: 'order-flag flag-idle' }, 'ההזמנה זוכתה.', o.note ? ` ${o.note}` : ''));
    return wrap;
  }

  function orderCard(o) {
    return el('article', { class: 'ocard' },
      el('div', { class: 'ocard-head' },
        el('h3', {}, el('a', { href: `#/account/orders/${o.id}` }, 'הזמנה ', ltr(o.id))),
        UI.orderChip(o.status)),
      el('p', { class: 'ocard-meta' }, `${UI.date(o.createdAt)} · ${itemsText(o)} · `, el('span', { class: 'num' }, UI.money(o.total))),
      o.status === 'received' ? (() => { const ps = payState(o); return el('p', { class: `order-flag flag-${ps.kind === 'bad' ? 'bad' : 'warn'}` }, ps.short); })() : null,
      stepper(o),
      o.tracking ? el('p', { class: 'ocard-track' }, UI.icon('truck'), 'מספר מעקב: ', ltr(o.tracking.number, 'mono')) : null,
      el('a', { class: 'btn btn-ghost btn-sm', href: `#/account/orders/${o.id}` }, 'לפרטי ההזמנה'));
  }

  function viewAccountOrders(me) {
    const orders = db.ordersFor(me.id).sort(byNewest);
    let content;
    if (!orders.length) {
      content = emptyState('עוד לא הזמנת אצלנו', 'אחרי ההזמנה הראשונה, כאן אפשר לעקוב אחריה.', el('a', { class: 'btn btn-primary', href: '#/' }, 'לחנות'));
    } else {
      const open = orders.filter((o) => STATUS[o.status].open);
      const closed = orders.filter((o) => !STATUS[o.status].open);
      const table = el('table', { class: 'table' },
        el('caption', { class: 'sr-only' }, 'הזמנות שהסתיימו'),
        el('thead', {}, el('tr', {}, ['הזמנה', 'תאריך', 'פריטים', 'סכום', 'מצב'].map((h, i) => el('th', { scope: 'col', class: i === 3 ? 'end' : null }, h)))),
        el('tbody', {}, closed.map((o) => el('tr', {},
          el('td', {}, el('a', { href: `#/account/orders/${o.id}` }, ltr(o.id))),
          el('td', { class: 'num' }, UI.date(o.createdAt)),
          el('td', {}, itemsText(o)),
          el('td', { class: 'num end' }, UI.money(o.total)),
          el('td', {}, UI.orderChip(o.status))))));
      content = el('div', { class: 'acc-body' },
        el('section', { 'aria-labelledby': 'open-title' },
          el('h2', { id: 'open-title', class: 'sec-title' }, 'הזמנות פתוחות', el('span', { class: 'sec-count num' }, String(open.length))),
          open.length ? el('div', { class: 'ocards' }, open.map(orderCard)) : el('p', { class: 'muted' }, 'אין הזמנות פתוחות כרגע.')),
        el('section', { 'aria-labelledby': 'closed-title' },
          el('h2', { id: 'closed-title', class: 'sec-title' }, 'הזמנות שהסתיימו', el('span', { class: 'sec-count num' }, String(closed.length))),
          closed.length ? el('div', { class: 'table-wrap' }, table) : el('p', { class: 'muted' }, 'עוד אין הזמנות שהסתיימו.')));
    }
    return { name: 'account', title: 'ההזמנות שלי', node: accountShell(me, 'orders', 'ההזמנות שלי', content) };
  }

  function byLabel(by) {
    if (by === 'customer') return 'את/ה';
    if (by === 'system') return 'אוטומטית';
    return 'צוות החנות';
  }

  function returnBox(me, o) {
    const win = db.returnWindow(o);
    const box = el('section', { class: 'card action-card', 'aria-labelledby': 'act-title' });
    if (o.status === 'delivered' && win.eligible) {
      const hasInEar = o.lines.some((l) => { const p = db.product(l.sku); return p && p.inEar; });
      const form = el('form', { class: 'return-form', novalidate: true, hidden: true },
        el('fieldset', { class: 'field' }, el('legend', {}, 'סיבת ההחזרה'),
          el('div', { class: 'choice' }, [['change', 'שינוי דעת (חרטה)'], ['defect', 'המוצר פגום או לא עובד'], ['mismatch', 'קיבלתי מוצר שונה ממה שהזמנתי']]
            .map(([v, l], i) => el('label', { class: 'choice-opt', for: `rr-${v}` }, el('input', { type: 'radio', name: 'reason', id: `rr-${v}`, value: v, checked: i === 0 ? true : null }), el('span', {}, l))))),
        UI.field({ id: 'rr-text', name: 'text', label: 'פרטים', type: 'textarea', rows: 3, maxlength: 600, help: 'מה קרה, ובאיזה מצב המוצר והאריזה.' }),
        el('button', { type: 'submit', class: 'btn btn-primary' }, 'שליחת בקשת החזרה'));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const reason = form.querySelector('input[name="reason"]:checked');
        const label = reason ? reason.parentElement.textContent : '';
        const details = form.querySelector('#rr-text').value.trim();
        const r = mutate(() => db.openTicket({ customerId: me.id, orderId: o.id, type: 'return', subject: `בקשת החזרה: ${label}`, text: details ? `${label}. ${details}` : '' }));
        if (!r.ok) { UI.showErrors(form, r.errors, { text: 'rr-text', type: 'rr-text' }); return; }
        UI.toast('בקשת ההחזרה נפתחה. נחזור אליך עם הנחיות אריזה ומשלוח חוזר.');
        location.hash = `#/account/support/${r.ticket.id}`;
      });
      const open = el('button', { type: 'button', class: 'btn btn-ghost', 'aria-expanded': 'false' }, UI.icon('return'), 'בקשת החזרה');
      open.addEventListener('click', () => {
        form.hidden = !form.hidden;
        open.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) form.querySelector('input').focus();
      });
      box.append(el('h2', { id: 'act-title' }, 'החזרה וביטול עסקה'),
        el('p', {}, win.daysLeft > 0 ? `אפשר לבקש החזרה עוד ${win.daysLeft} ימים.` : 'היום הוא היום האחרון לבקש החזרה.'),
        el('p', { class: 'fine' }, 'בביטול בגלל שינוי דעת חלים דמי ביטול של 5% או 100 ₪, הנמוך מביניהם, ועלות המשלוח החוזר. במוצר פגום אין דמי ביטול.'),
        hasInEar ? el('p', { class: 'fine' }, 'אוזניות תוך-אוזן שנפתחו אינן ניתנות להחזרה בחרטה.') : null,
        open, form);
    } else if (o.status === 'delivered') {
      box.append(el('h2', { id: 'act-title' }, 'תקלה במוצר?'),
        el('p', {}, 'עברו 14 יום מהמסירה, ולכן אי אפשר לבטל בגלל שינוי דעת. אם יש תקלה, פתחו קריאת אחריות. אזרח ותיק, אדם עם מוגבלות או עולה חדש: פנו לשירות, ייתכן שמגיעה לכם תקופה ארוכה יותר.'),
        el('a', { class: 'btn btn-ghost', href: `#/account/support?type=warranty&order=${encodeURIComponent(o.id)}` }, UI.icon('shield'), 'פתיחת קריאת אחריות'));
    } else if (o.status === 'return_requested') {
      box.append(el('h2', { id: 'act-title' }, 'בקשת החזרה בטיפול'),
        el('p', {}, 'אפשר לעקוב ולהשיב לצוות בעמוד השירות.'),
        el('a', { class: 'btn btn-ghost', href: '#/account/support' }, UI.icon('chat'), 'לשירות ופניות'));
    } else if (STATUS[o.status].open) {
      box.append(el('h2', { id: 'act-title' }, 'שאלה על ההזמנה?'),
        el('p', {}, o.status === 'received' ? 'רוצה לשנות משהו או לבטל לפני התשלום? כתבו לנו.' : 'נשמח לעזור עם המשלוח או כל שאלה אחרת.'),
        el('a', { class: 'btn btn-ghost', href: `#/account/support?type=delivery&order=${encodeURIComponent(o.id)}` }, UI.icon('chat'), 'פנייה לשירות'));
    } else {
      box.append(el('h2', { id: 'act-title' }, 'צריך עזרה?'),
        el('a', { class: 'btn btn-ghost', href: `#/account/support?type=question&order=${encodeURIComponent(o.id)}` }, UI.icon('chat'), 'פנייה לשירות'));
    }
    return box;
  }

  function viewAccountOrder(me, id) {
    const o = db.order(id);
    if (!o || o.customerId !== me.id) {
      return { name: 'account', title: 'ההזמנה לא נמצאה', node: accountShell(me, 'orders', 'ההזמנה לא נמצאה', emptyState('לא מצאנו את ההזמנה הזאת בחשבון שלך', null, el('a', { class: 'btn btn-ghost', href: '#/account' }, 'לכל ההזמנות'))) };
    }
    const lines = el('table', { class: 'table' },
      el('caption', { class: 'sr-only' }, 'פריטים בהזמנה'),
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'מוצר'), el('th', { scope: 'col', class: 'end' }, 'כמות'), el('th', { scope: 'col', class: 'end' }, 'מחיר'), el('th', { scope: 'col', class: 'end' }, 'סה"כ'))),
      el('tbody', {}, o.lines.map((l) => el('tr', {},
        el('td', {}, el('a', { href: `#/p/${l.sku}` }, l.name), l.preorder ? el('span', { class: 'fine' }, ' · הזמנה מוקדמת') : null),
        el('td', { class: 'num end' }, String(l.qty)),
        el('td', { class: 'num end' }, UI.money(l.price)),
        el('td', { class: 'num end' }, UI.money(l.price * l.qty))))));
    const docs = o.documents.length
      ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
        el('caption', { class: 'sr-only' }, 'מסמכי מס'),
        el('thead', {}, el('tr', {}, ['מסמך', 'מספר', 'תאריך', 'סכום', 'צפייה'].map((h, i) => el('th', { scope: 'col', class: i === 3 ? 'end' : null }, h)))),
        el('tbody', {}, o.documents.map((d) => el('tr', {},
          el('td', {}, UI.icon('doc', 'cell-icon'), d.type),
          el('td', {}, ltr(d.number, 'mono')),
          el('td', { class: 'num' }, UI.date(d.issuedAt)),
          el('td', { class: 'num end' }, UI.money(d.amount)),
          // המסמך המלא להדפסה (הדמיה): app/invoice/. פתוח רק לבעל ההזמנה ולצוות
          el('td', {}, el('a', { href: `../invoice/#/${encodeURIComponent(o.id)}/${encodeURIComponent(d.number)}`, target: '_blank', rel: 'noopener' },
            'הצגה והדפסה', el('span', { class: 'sr-only' }, ` של ${d.type} ${d.number} (נפתח בלשונית חדשה)`))))))))
      : el('p', { class: 'muted' }, o.payment.status === 'pending' ? 'החשבונית תופק אחרי התשלום.' : 'אין מסמכים להזמנה הזאת.');
    const ps = payState(o);
    const payBox = ps.action && o.status === 'received'
      ? el('div', { class: `pay-state pay-state-${ps.kind}` }, el('p', { class: 'pay-state-title' }, ps.title), ps.text ? el('p', {}, ps.text) : null, payButton(o, ps.action))
      : null;
    const timeline = el('ol', { class: 'timeline' }, o.timeline.map((e) => el('li', {},
      el('span', { class: 'tl-dot', 'aria-hidden': 'true' }),
      el('p', { class: 'tl-what' }, e.title || (STATUS[e.status] || { label: e.status }).label),
      el('p', { class: 'tl-meta' }, `${UI.dateTime(e.at)} · ${byLabel(e.by)}`),
      e.note ? el('p', { class: 'tl-note' }, e.note) : null)));
    const content = el('div', { class: 'acc-body order-detail' },
      el('div', { class: 'od-top' }, UI.orderChip(o.status), el('span', { class: 'muted' }, `הוזמנה ב-${UI.dateTime(o.createdAt)}`),
        el('button', { type: 'button', class: 'btn btn-ghost btn-sm print-btn', on: { click: () => window.print() } }, 'הדפסת סיכום')),
      stepper(o),
      el('div', { class: 'od-grid' },
        el('div', { class: 'od-main' },
          el('section', { 'aria-labelledby': 'od-items' }, el('h2', { id: 'od-items', class: 'sec-title' }, 'פריטים'), el('div', { class: 'table-wrap' }, lines), totalsList(o, { shipLabel: shipName(o.delivery.method) })),
          el('section', { 'aria-labelledby': 'od-docs' }, el('h2', { id: 'od-docs', class: 'sec-title' }, 'חשבוניות ומסמכים'), docs),
          el('section', { 'aria-labelledby': 'od-tl' }, el('h2', { id: 'od-tl', class: 'sec-title' }, 'היסטוריה'), timeline)),
        el('div', { class: 'od-side' },
          el('section', { class: 'card', 'aria-labelledby': 'od-ship' },
            el('h2', { id: 'od-ship' }, 'משלוח ותשלום'),
            el('dl', { class: 'kv' },
              el('div', {}, el('dt', {}, 'משלוח'), el('dd', {}, shipName(o.delivery.method))),
              el('div', {}, el('dt', {}, 'יעד'), el('dd', {}, [o.delivery.street, o.delivery.city].filter(Boolean).join(', '))),
              o.tracking ? el('div', {}, el('dt', {}, 'מספר מעקב'), el('dd', {}, ltr(o.tracking.number, 'mono'))) : null,
              el('div', {}, el('dt', {}, 'תשלום'), el('dd', {}, payLine(o.payment))),
              el('div', {}, el('dt', {}, 'מצב תשלום'), el('dd', {}, ps.short))),
            payBox),
          returnBox(me, o))));
    const shell = accountShell(me, 'orders', `הזמנה ${o.id}`, content);
    shell.querySelector('h1').textContent = '';
    shell.querySelector('h1').append('הזמנה ', ltr(o.id));
    shell.insertBefore(crumbs([['#/account', 'ההזמנות שלי'], [`#/account/orders/${o.id}`, o.id]]), shell.firstChild);
    return { name: 'account', title: `הזמנה ${o.id}`, node: shell };
  }

  function ticketForm(me, params) {
    const orders = db.ordersFor(me.id).sort(byNewest);
    const typeVal = params && TICKET_TYPES[params.get('type')] ? params.get('type') : 'question';
    const orderVal = params ? params.get('order') || '' : '';
    const form = el('form', { class: 'ticket-form card', novalidate: true, 'aria-labelledby': 'tk-title' },
      el('h2', { id: 'tk-title' }, 'פנייה חדשה'),
      el('div', { class: 'form-grid' },
        UI.field({ id: 'tk-type', name: 'type', label: 'נושא', type: 'select', value: typeVal, options: Object.keys(TICKET_TYPES).map((k) => ({ value: k, label: TICKET_TYPES[k] })) }),
        UI.field({ id: 'tk-order', name: 'orderId', label: 'הזמנה', type: 'select', optional: true, value: orderVal, options: [{ value: '', label: 'בלי הזמנה מסוימת' }].concat(orders.map((o) => ({ value: o.id, label: `${o.id} · ${UI.date(o.createdAt)} · ${itemsText(o)}` }))) }),
        UI.field({ id: 'tk-subject', name: 'subject', label: 'כותרת', optional: true, maxlength: 80, wide: true }),
        UI.field({ id: 'tk-text', name: 'text', label: 'במה אפשר לעזור?', type: 'textarea', rows: 4, maxlength: 1000, wide: true })),
      el('button', { type: 'submit', class: 'btn btn-primary' }, 'שליחת הפנייה'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const r = mutate(() => db.openTicket({
        customerId: me.id, orderId: fd.get('orderId') || null, type: fd.get('type'),
        subject: String(fd.get('subject') || '').trim(), text: fd.get('text'),
      }));
      if (!r.ok) {
        if (r.errors.customerId) UI.toast(r.errors.customerId, { kind: 'bad' });
        UI.showErrors(form, r.errors, { type: 'tk-type', orderId: 'tk-order', text: 'tk-text' });
        return;
      }
      UI.toast('הפנייה נשלחה. התשובה תופיע כאן.');
      location.hash = `#/account/support/${r.ticket.id}`;
    });
    return form;
  }

  function ticketThread(me, t) {
    const st = TICKET_FOR_CUSTOMER[t.status] || { label: t.status, kind: 'idle' };
    const msgs = el('ol', { class: 'thread' }, t.messages.map((m) => el('li', { class: `msg msg-${m.from === 'customer' ? 'me' : 'team'}` },
      el('p', { class: 'msg-who' }, m.from === 'customer' ? 'את/ה' : 'צוות Shon Electronics', el('span', { class: 'msg-time' }, ` · ${UI.dateTime(m.at)}`)),
      el('p', { class: 'msg-text' }, m.text))));
    const head = el('div', { class: 'thread-head' },
      el('h2', { id: 'th-title' }, t.subject),
      el('p', { class: 'muted' }, UI.chip(st.kind, st.label), ` ${TICKET_TYPES[t.type] || ''}`, t.orderId ? ' · הזמנה ' : '', t.orderId ? el('a', { href: `#/account/orders/${t.orderId}` }, ltr(t.orderId)) : null));
    let reply;
    if (t.status === 'resolved') {
      reply = el('p', { class: 'muted' }, 'הפנייה טופלה. צריך עוד משהו? ', el('a', { href: `#/account/support?type=${t.type}${t.orderId ? `&order=${encodeURIComponent(t.orderId)}` : ''}` }, 'פתיחת פנייה חדשה'));
    } else {
      reply = el('form', { class: 'reply-form', novalidate: true },
        UI.field({ id: 'rp-text', name: 'text', label: 'תשובה', type: 'textarea', rows: 3, maxlength: 1000 }),
        el('button', { type: 'submit', class: 'btn btn-primary' }, 'שליחה'));
      reply.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = reply.querySelector('#rp-text').value;
        const r = mutate(() => db.replyTicket(t.id, { from: 'customer', customerId: me.id, text }));
        if (!r.ok) { if (r.errors) UI.showErrors(reply, r.errors, { text: 'rp-text' }); else UI.toast(r.error, { kind: 'bad' }); return; }
        UI.toast('ההודעה נשלחה');
        route({ soft: true });
        const box = document.getElementById('rp-text');
        if (box) box.focus();
      });
    }
    return el('section', { class: 'card thread-card', 'aria-labelledby': 'th-title' }, head, msgs, reply);
  }

  function viewAccountSupport(me, id, params) {
    const tickets = db.ticketsFor(me.id).sort(byNewest);
    const t = id ? tickets.find((x) => x.id === id) : null;
    const list = el('ul', { class: 'tickets', role: 'list' }, tickets.map((x) => {
      const st = TICKET_FOR_CUSTOMER[x.status] || { label: x.status, kind: 'idle' };
      return el('li', {}, el('a', { href: `#/account/support/${x.id}`, class: 'ticket-link', 'aria-current': t && t.id === x.id ? 'true' : null },
        el('span', { class: 'ticket-sub' }, x.subject),
        el('span', { class: 'ticket-meta' }, `${UI.date(x.createdAt)} · ${TICKET_TYPES[x.type] || ''}`),
        UI.chip(st.kind, st.label)));
    }));
    const side = el('div', { class: 'sup-side' },
      el('h2', { class: 'sec-title' }, 'הפניות שלי', el('span', { class: 'sec-count num' }, String(tickets.length))),
      tickets.length ? list : el('p', { class: 'muted' }, 'עוד לא פתחת פניות.'),
      t ? el('a', { class: 'btn btn-ghost btn-block', href: '#/account/support' }, UI.icon('plus'), 'פנייה חדשה') : null);
    let mainCol;
    if (id && !t) mainCol = emptyState('הפנייה לא נמצאה', null, el('a', { class: 'btn btn-ghost', href: '#/account/support' }, 'לכל הפניות'));
    else mainCol = t ? ticketThread(me, t) : ticketForm(me, params);
    const content = el('div', { class: 'acc-body sup-layout' }, mainCol, side);
    return { name: 'account', title: t ? t.subject : 'שירות ופניות', node: accountShell(me, 'support', 'שירות ופניות', content, 'תשובות הצוות מופיעות כאן, ליד כל פנייה.') };
  }

  function viewAccountProfile(me) {
    const form = el('form', { class: 'card profile-form', novalidate: true, 'aria-labelledby': 'pf-title' },
      el('h2', { id: 'pf-title' }, 'פרטי קשר'),
      el('dl', { class: 'kv' },
        el('div', {}, el('dt', {}, 'שם'), el('dd', {}, me.name)),
        el('div', {}, el('dt', {}, 'מייל'), el('dd', {}, ltr(me.email))),
        me.company ? el('div', {}, el('dt', {}, 'חברה'), el('dd', {}, me.company)) : null,
        el('div', {}, el('dt', {}, 'לקוח מאז'), el('dd', { class: 'num' }, UI.date(me.since)))),
      el('div', { class: 'form-grid' },
        UI.field({ id: 'pf-phone', name: 'phone', label: 'טלפון נייד', type: 'tel', dir: 'ltr', inputmode: 'tel', autocomplete: 'tel', value: me.phone }),
        UI.field({ id: 'pf-city', name: 'city', label: 'עיר', autocomplete: 'address-level2', value: me.city })),
      el('button', { type: 'submit', class: 'btn btn-primary' }, 'שמירת השינויים'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = mutate(() => db.updateCustomer(me.id, { phone: form.querySelector('#pf-phone').value, city: form.querySelector('#pf-city').value }));
      if (!r.ok) { UI.showErrors(form, r.errors || {}, { phone: 'pf-phone', city: 'pf-city' }); return; }
      UI.toast('הפרטים נשמרו');
      route({ soft: true });
    });

    const mk = el('input', { type: 'checkbox', id: 'pf-marketing', role: 'switch', checked: me.marketing ? true : null });
    const mkState = el('p', { class: 'fine', id: 'pf-mk-state' }, me.marketing
      ? `ההסכמה ניתנה ב-${UI.date(me.marketingAt)}.`
      : me.marketingAt ? `ההסכמה בוטלה ב-${UI.date(me.marketingAt)}.` : 'לא ניתנה הסכמה לדיוור.');
    mk.setAttribute('aria-describedby', 'pf-mk-state');
    mk.addEventListener('change', () => {
      const r = mutate(() => db.updateCustomer(me.id, { marketing: mk.checked }));
      if (!r.ok) { UI.toast('לא הצלחנו לשמור. נסו שוב.', { kind: 'bad' }); mk.checked = !mk.checked; return; }
      UI.toast(mk.checked ? 'נרשמת לעדכונים במייל' : 'הדיוור בוטל. לא נשלח אליך עדכונים שיווקיים');
      route({ soft: true });
      const again = document.getElementById('pf-marketing');
      if (again) again.focus();
    });
    const consent = el('section', { class: 'card', 'aria-labelledby': 'mk-title' },
      el('h2', { id: 'mk-title' }, 'דיוור'),
      el('label', { class: 'check switch', for: 'pf-marketing' }, mk, el('span', {}, 'עדכונים על מוצרים חדשים ומבצעים במייל')),
      mkState,
      el('p', { class: 'fine' }, 'הודעות על הזמנות, משלוחים ושירות נשלחות בכל מקרה, כי הן חלק מהשירות.'));

    const dl = el('button', { type: 'button', class: 'btn btn-ghost' }, UI.icon('download'), 'הורדת המידע שלי');
    dl.addEventListener('click', () => {
      const data = db.exportCustomerData(me.id);
      if (!data) { UI.toast('לא נמצא מידע להורדה', { kind: 'bad' }); return; }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: `shon-electronics-${me.id}.json`, class: 'sr-only' }, 'הורדה');
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      UI.toast('הקובץ ירד למחשב שלך');
    });
    const out = el('button', { type: 'button', class: 'btn btn-ghost' }, 'יציאה מהחשבון');
    out.addEventListener('click', () => {
      mutate(() => db.session.signOut());
      updateAccountLink();
      UI.toast('יצאת מהחשבון');
      location.hash = '#/';
    });
    const data = el('section', { class: 'card', 'aria-labelledby': 'data-title' },
      el('h2', { id: 'data-title' }, 'המידע שלך'),
      el('p', {}, 'אפשר להוריד קובץ עם כל מה שנשמר עליך אצלנו: פרטים, הזמנות ופניות. לבקשת מחיקה, כתבו לנו בשירות ופניות.'),
      el('div', { class: 'row-actions' }, dl, out));
    const content = el('div', { class: 'acc-body profile-grid' }, form, el('div', { class: 'stack' }, consent, data));
    return { name: 'account', title: 'הפרטים שלי', node: accountShell(me, 'profile', 'הפרטים שלי', content) };
  }

  function viewAccount(parts, params) {
    const me = db.session.customer();
    if (!me) return viewSignIn();
    if (parts[1] === 'orders' && parts[2]) return viewAccountOrder(me, parts[2]);
    if (parts[1] === 'support') return viewAccountSupport(me, parts[2], params);
    if (parts[1] === 'profile') return viewAccountProfile(me);
    return viewAccountOrders(me);
  }

  /* ---------- עמודי מידע ---------- */
  const T = (head, rows) => ({ head, rows });
  const INFO = {
    shipping: {
      title: 'משלוחים',
      intro: 'כל הזמנה נארזת באריזה מגינה.',
      sections: [
        { h: 'שיטות משלוח ועלויות', table: T(['שיטה', 'עלות', 'זמן'], SHIP.map((m) => [m.name, m.freeAbove ? `${m.price} ₪, חינם מ-${FREE_FROM} ₪ ומעלה` : `${m.price} ₪`, m.eta])) },
        { h: 'משלוח חינם', p: [`בהזמנה של ${FREE_FROM} ₪ ומעלה (כולל מע"מ, אחרי הנחות ולפני דמי המשלוח) משלוח שליח עד הבית חינם, לכל הארץ.`] },
        { h: 'זמני אספקה לפי אזור', table: T(['אזור', 'ימי עסקים'], [
          ['גוש דן והמרכז', '1–3'], ['חיפה, ירושלים, באר שבע והערים הגדולות', '2–4'],
          ['פריפריה, צפון ודרום מרוחקים', '3–5'], ['אילת ויישובים מבודדים', '4–6']]) },
        { h: 'שעת סגירה להזמנות', p: ['הזמנה שהושלמה ושולמה עד 14:00 ביום עסקים נמסרת לשליח באותו יום. הזמנה אחרי 14:00, בשישי, בשבת ובחגים מטופלת ביום העסקים הבא. בשישי, בשבת ובחגים אין משלוחים.'] },
        { h: 'מעקב', p: ['כשההזמנה יוצאת, מספר המעקב מופיע באזור האישי, ליד ההזמנה.'] },
        { h: 'אם אין מענה בכתובת', list: ['השליח ינסה שוב ביום העסקים הבא, או יתאם מועד אחר בטלפון.', 'אפשר להעביר את המשלוח לנקודת איסוף קרובה.', 'אחרי שני ניסיונות שלא הצליחו, החבילה חוזרת למחסן ונתאם מחדש. ייתכן חיוב על משלוח נוסף.'] },
        { h: 'נזק בהובלה', p: ['מוצר שהגיע פגום בגלל ההובלה מוחלף במלואו, בלי עלות. דווחו לנו בתוך 48 שעות מהמסירה, צרפו תמונות של האריזה ושל המוצר, ושמרו את האריזה עד סוף הטיפול.'] },
        { h: 'איפה אנחנו משלחים', p: ['בתוך ישראל בלבד.'] },
      ],
    },
    returns: {
      title: 'החזרות וביטולים',
      intro: 'אפשר לבטל עסקה גם אם המוצר תקין. התנאים שונים בין ביטול בגלל שינוי דעת לבין מוצר פגום.',
      sections: [
        { h: 'ביטול עסקה בתוך 14 יום', p: ['בהזמנה באתר (עסקה מרחוק) אפשר לבטל את העסקה בתוך 14 יום מיום קבלת המוצר או מיום קבלת מסמך פרטי העסקה, המאוחר מביניהם.', 'לאדם עם מוגבלות, לאזרח ותיק (מעל גיל 65) ולעולה חדש: עד 4 חודשים מיום העסקה, אם העסקה כללה שיחה, ובהצגת תעודה מתאימה.'] },
        { h: 'דמי ביטול בשינוי דעת', p: ['5% ממחיר העסקה או 100 ₪, הנמוך מביניהם. עלות המשלוח בחזרה על הלקוח.'] },
        { h: 'מצב המוצר בהחזרה', list: ['שלם, בלי נזק, שריטות או סימני שימוש מעבר לבדיקה סבירה.', 'באריזה המקורית, עם כל האביזרים, הכבלים, המדריכים והמתנות.', 'מנותק מחשבון יצרן (למשל Apple ID או חשבון Google), כדי שאפשר יהיה לאפס אותו.'] },
        { h: 'מה לא מחזירים בשינוי דעת', list: ['תוכנה, משחקים דיגיטליים ורישיונות שנפתחו או מומשו.', 'אוזניות תוך-אוזן ורפידות אוזניים שנפתחו, מטעמי היגיינה.', 'כרטיסי מתנה ושוברים.', 'מוצר שהוזמן או הותאם במיוחד בשבילך.'], p: ['זכות ההחזרה בגלל פגם נשמרת תמיד.'] },
        { h: 'מוצר פגום או שונה ממה שהוזמן', p: ['החזר מלא, החלפה או תיקון, בלי דמי ביטול ובלי עלות משלוח. מוצר שלא עובד בתוך 48 שעות מהקבלה מוחלף מיד במוצר חדש זהה, לפי המלאי.'] },
        { h: 'ההחזר הכספי', p: ['בתוך 14 יום מהיום שבו התקבלה הודעת הביטול, לאמצעי התשלום המקורי. בשינוי דעת מנכים את דמי הביטול. עם ההחזר מופקת חשבונית זיכוי, והחשבונית המקורית נשארת.'] },
        { h: 'איך מבקשים החזרה', list: ['נכנסים לאזור האישי ופותחים את ההזמנה.', 'לוחצים על "בקשת החזרה" ובוחרים סיבה.', 'נחזור אליך עם הנחיות אריזה ותווית משלוח חוזר.'], link: ['#/account', 'לאזור האישי'] },
      ],
    },
    warranty: {
      title: 'אחריות',
      intro: 'האחריות נספרת מיום הרכישה, לפי החשבונית. תקופת האחריות של כל מוצר מופיעה בעמוד המוצר.',
      sections: [
        { h: 'תקופות אחריות לפי קטגוריה', table: T(['קטגוריה', 'אחריות'], [
          ['סמארטפונים וטאבלטים', '24 חודשים'], ['מחשבים ניידים', '24 חודשים'], ['מחשבים ניידים בדרגת פרימיום', '36 חודשים'],
          ['מסכים וטלוויזיות', '24 חודשים'], ['אוזניות ואודיו פרימיום', '24 חודשים'], ['אוזניות בסיסיות', '12 חודשים'],
          ['מצלמות ורחפנים', '24 חודשים'], ['שעונים חכמים', '12 חודשים'], ['קונסולות ואביזרי גיימינג', '12 חודשים'],
          ['מקלדות ועכברים', '12 חודשים'], ['כבלים, מגנים וכיסויים', '6 חודשים']]) },
        { h: 'מה מכוסה', list: ['פגמי ייצור ברכיבים ובהרכבה.', 'תקלה בשימוש סביר: מסך שלא נדלק, סוללה שלא נטענת, כפתור שלא מגיב.', 'ירידה חריגה בקיבולת הסוללה, לפי מדיניות היצרן.'] },
        { h: 'מה לא מכוסה', list: ['נזק פיזי: שבר, סדק, מעיכה או נפילה.', 'חדירת נוזלים, גם במכשיר עמיד למים.', 'פתיחה או תיקון במעבדה לא מורשית.', 'בלאי טבעי ואביזרים מתכלים.', 'אובדן מידע. כדאי לגבות לפני שמוסרים מכשיר לתיקון.'] },
        { h: 'איך מממשים אחריות', list: ['פותחים קריאת אחריות באזור האישי, ליד ההזמנה.', 'מקבלים הנחיות: איסוף בשליח או הפניה למעבדה מורשית.', 'אם התקלה מכוסה, המוצר מתוקן או מוחלף בלי עלות. אם לא, נשלח הצעת מחיר לאישור לפני כל עבודה.'] },
        { h: 'זמני טיפול', p: ['תיקון במעבדה לוקח לרוב 7–14 ימי עסקים, לפי זמינות חלקים. מקרים מורכבים עד 21 ימי עסקים, ונעדכן אותך בדרך.'] },
      ],
    },
    privacy: {
      title: 'מדיניות פרטיות',
      intro: 'אנחנו אוספים רק מה שצריך כדי למכור, לשלוח ולתת שירות. עודכן: דצמבר 2026.',
      sections: [
        { h: 'מה אנחנו שומרים', list: ['פרטי קשר: שם, מייל, טלפון, עיר וכתובת למשלוח.', 'פרטי ההזמנות, המסמכים והמשלוחים.', 'הודעות שכתבת לשירות הלקוחות.', 'הסכמה לדיוור, אם נתת, והתאריך שבו נתת או ביטלת אותה.'] },
        { h: 'למה', list: ['כדי לספק את ההזמנה ולתאם משלוח.', 'כדי להפיק חשבוניות ומסמכים.', 'כדי לטפל בפניות, בהחזרות ובאחריות.', 'כדי לשלוח עדכונים שיווקיים, רק אם הסכמת.'] },
        { h: 'פרטי תשלום', p: ['פרטי כרטיס אשראי לא נקלטים באתר ולא נשמרים אצלנו. התשלום בכרטיס נעשה בעמוד של חברת הסליקה.'] },
        { h: 'עם מי משתפים', p: ['רק עם מי שצריך את המידע כדי לבצע את ההזמנה: חברת השילוח מקבלת שם, טלפון וכתובת, וחברת הסליקה מקבלת את מה שמוזן בעמוד שלה. אנחנו לא מוכרים מידע.'] },
        { h: 'מה נשמר בדפדפן שלך', p: ['האתר לא משתמש בעוגיות פרסום או בכלי מעקב. סל הקניות, הכניסה לאזור האישי והעדפות התצוגה והנגישות נשמרים באחסון המקומי של הדפדפן, כדי שהאתר יזכור אותם.'] },
        { h: 'הזכויות שלך', list: ['לראות את המידע ולהוריד אותו: באזור האישי, בעמוד "הפרטים שלי".', 'לתקן פרטים: באותו עמוד, או בפנייה אלינו.', 'לבטל הסכמה לדיוור: בכל רגע, באזור האישי.', 'לבקש מחיקה: בפנייה לשירות. מסמכי מס נשמרים לתקופה שהחוק מחייב.'] },
      ],
    },
    terms: {
      title: 'תקנון ותנאי שימוש',
      intro: 'כמה כללים פשוטים לקנייה באתר. עודכן: דצמבר 2026.',
      sections: [
        { h: 'ההזמנה', p: ['ההזמנה נקלטת כשהיא מופיעה באזור האישי, ויוצאת לדרך אחרי התשלום. אם מוצר אזל או שנפלה טעות במחיר, נעדכן אותך ונחזיר את מלוא התשלום אם יתבצע.'] },
        { h: 'מחירים', p: ['המחירים בשקלים וכוללים מע"מ 18%. דמי המשלוח מוצגים בקופה לפני התשלום.'] },
        { h: 'תשלום', list: [`כרטיס אשראי, בעמוד המאובטח של ספק הסליקה. ${installmentsRule()}`, 'Bit או Apple Pay / Google Pay, דרך העמוד של ספק הסליקה.', 'העברה בנקאית. פרטי החשבון נשלחים במייל, וההזמנה יוצאת אחרי שההעברה נקלטת.'], p: ['ברכישה פרטית בתשלום מיידי מופקת חשבונית מס-קבלה. לקוח עסקי מקבל חשבונית מס עם פרטי העסק. בביטול מופקת חשבונית זיכוי.'] },
        { h: 'מלאי והזמנה מוקדמת', p: ['מוצר שמסומן "הזמנה מוקדמת" אינו במלאי כרגע. נציג יתאם איתך מועד אספקה משוער.'] },
        { h: 'משלוח, ביטול ואחריות', p: ['לפי עמודי המשלוחים, ההחזרות והאחריות באתר.'], links: [['#/info/shipping', 'משלוחים'], ['#/info/returns', 'החזרות וביטולים'], ['#/info/warranty', 'אחריות']] },
        { h: 'מידע על המוצרים', p: ['המפרטים לפי נתוני היצרן. התמונות להמחשה.'] },
        { h: 'האזור האישי', p: ['הכניסה לאזור האישי היא עם המייל שבו הזמנת והסיסמה שבחרת בקופה. אנחנו לא שומרים את הסיסמה עצמה, רק טביעה שלה (hash). שמרו על פרטי הקשר מעודכנים, כדי שנוכל לתאם משלוח ושירות.'] },
      ],
    },
    accessibility: {
      title: 'הצהרת נגישות',
      intro: 'אנחנו רוצים שכל אחד יוכל לקנות אצלנו בנוחות. היעד שלנו הוא עמידה בהנחיות WCAG 2.2 ברמה AA.',
      sections: [
        { h: 'מה יש באתר', list: [
          'עברית מימין לשמאל, עם קוד, דגמים ומספרים בכיוון הנכון.',
          'ניווט מלא במקלדת, קישור "דלג לתוכן הראשי" ופוקוס שנראה לעין.',
          'פאנל נגישות: הגדלת טקסט עד 175%, תצוגה כהה או בהירה, ניגודיות גבוהה, עצירת אנימציות, הדגשת קישורים וגופן קריא.',
          'כיבוד ההגדרה "הפחתת תנועה" של מערכת ההפעלה.',
          'טפסים עם תוויות, הודעות שגיאה ברורות ומעבר לשדה הראשון שצריך לתקן.',
          'תגיות מצב שמשלבות צבע, צורה ומילה, ולא רק צבע.',
          'האתר מותאם למסכי טלפון, טאבלט ומחשב.'] },
        { h: 'עדכון ההצהרה', p: ['ההצהרה עודכנה ב-06.12.2026. אנחנו ממשיכים לשפר את נגישות האתר, וייתכן שעדיין יש רכיבים שלא הונגשו במלואם.'] },
        { h: 'נתקלת בבעיה?', p: ['ספרו לנו מה ניסית לעשות ובאיזה עמוד, ונחזור אליך.'], link: ['#/info/contact', 'לעמוד יצירת הקשר'] },
      ],
    },
  };
  const INFO_NAV = [['shipping', 'משלוחים'], ['returns', 'החזרות וביטולים'], ['warranty', 'אחריות'], ['privacy', 'מדיניות פרטיות'], ['terms', 'תקנון ותנאי שימוש'], ['accessibility', 'הצהרת נגישות'], ['contact', 'יצירת קשר']];

  function infoNav(active) {
    return el('nav', { class: 'info-nav', 'aria-label': 'מידע ושירות' },
      el('ul', { role: 'list' }, INFO_NAV.map(([k, l]) => el('li', {}, el('a', { href: `#/info/${k}`, 'aria-current': k === active ? 'page' : null }, l)))));
  }

  function renderInfoSection(s) {
    const sec = el('section', { class: 'info-sec' }, el('h2', {}, s.h));
    (s.p || []).forEach((t, i) => sec.append(el('p', { id: i === 0 && s.pId ? s.pId : null }, t)));
    if (s.list) sec.append(el('ul', { class: 'info-list' }, s.list.map((t) => el('li', {}, t))));
    if (s.table) {
      sec.append(el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
        el('caption', { class: 'sr-only' }, s.h),
        el('thead', {}, el('tr', {}, s.table.head.map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, s.table.rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c))))))));
    }
    if (s.link) sec.append(el('p', {}, el('a', { class: 'more-link', href: s.link[0] }, s.link[1], UI.icon('arrow'))));
    if (s.links) sec.append(el('p', { class: 'link-row' }, s.links.map(([h, l]) => el('a', { href: h }, l))));
    return sec;
  }

  function viewContact() {
    const me = db.session.customer();
    let body;
    if (me) {
      body = el('div', {},
        el('p', { class: 'page-sub' }, `מחובר/ת בתור ${me.name}. הפנייה תישמר באזור האישי, ושם תופיע התשובה.`),
        ticketForm(me, new URLSearchParams('type=question')));
    } else {
      const requestId = uid();
      const form = el('form', { class: 'card contact-form', novalidate: true, 'aria-labelledby': 'ct-title' },
        el('h2', { id: 'ct-title' }, 'כתבו לנו'),
        el('div', { class: 'form-grid' },
          UI.field({ id: 'ct-name', name: 'Name', label: 'שם מלא', autocomplete: 'name', maxlength: 80 }),
          UI.field({ id: 'ct-email', name: 'Email', label: 'מייל', type: 'email', dir: 'ltr', inputmode: 'email', autocomplete: 'email' }),
          UI.field({ id: 'ct-phone', name: 'Phone', label: 'טלפון', type: 'tel', dir: 'ltr', inputmode: 'tel', autocomplete: 'tel', optional: true }),
          UI.field({ id: 'ct-company', name: 'Company', label: 'שם חברה', optional: true, autocomplete: 'organization' }),
          UI.field({ id: 'ct-msg', name: 'Interest', label: 'במה אפשר לעזור?', type: 'textarea', rows: 4, maxlength: 300, wide: true, help: 'עד 300 תווים.' })),
        el('p', { class: 'privacy-note' }, 'נשתמש בפרטים רק כדי לחזור אליך בנושא הפנייה. ', el('a', { href: '#/info/privacy' }, 'מדיניות הפרטיות')),
        el('button', { type: 'submit', class: 'btn btn-primary' }, 'שליחה'));
      const done = el('div', { class: 'card sent', role: 'status', hidden: true });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!leads) { UI.toast('הטופס לא זמין כרגע. נסו לרענן את העמוד.', { kind: 'bad' }); return; }
        const fd = new FormData(form);
        const input = { Name: fd.get('Name'), Email: fd.get('Email'), Phone: fd.get('Phone'), Company: fd.get('Company'), Interest: String(fd.get('Interest') || '').trim(), Source: 'Form' };
        const map = { Name: 'ct-name', Email: 'ct-email', Phone: 'ct-phone', Company: 'ct-company', Interest: 'ct-msg' };
        if (!input.Interest) { UI.showErrors(form, { Interest: 'נא לכתוב במה אפשר לעזור' }, map); return; }
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        let r = await leads.create(input, { requestId });
        if (!r.ok && r.duplicateOf) {
          r = await leads.update(r.duplicateOf.id, { Interest: input.Interest, Phone: input.Phone || r.duplicateOf.Phone, Company: input.Company || r.duplicateOf.Company });
        }
        btn.disabled = false;
        if (!r.ok) {
          if (r.errors) UI.showErrors(form, r.errors, map);
          else UI.toast(r.message || 'לא הצלחנו לשמור את הפנייה. נסו שוב.', { kind: 'bad' });
          return;
        }
        form.hidden = true;
        done.hidden = false;
        UI.clear(done).append(el('h2', {}, 'קיבלנו, תודה.'), el('p', {}, 'נציג יחזור אליך במייל. אם כבר הזמנת אצלנו, אפשר גם לפתוח פנייה מהאזור האישי.'));
        done.setAttribute('tabindex', '-1');
        done.focus();
        // n8n: הפנייה נשלחת גם ל-WF13 (lead.create ← WF3), ושורת המצב מספרת מה קרה באמת
        if (api && api.isConfigured()) {
          const line = el('p', { class: 'sync-state sync-idle', role: 'status' }, 'מעדכנים את מערכת הפניות של הצוות…');
          done.append(line);
          const res = await api.publicCall('lead.create', { name: input.Name, email: input.Email, phone: input.Phone || '', company: input.Company || '', interest: input.Interest });
          const okLead = res.ok && (res.status === 'new' || res.status === 'duplicate');
          line.className = `sync-state sync-${okLead ? 'ok' : 'warn'}`;
          line.textContent = okLead ? 'הפנייה נקלטה גם במערכת הפניות של הצוות.' : `הפנייה שמורה כאן, אבל לא הגיעה כרגע למערכת הפניות של הצוות (${res.message}).`;
        }
      });
      body = el('div', {}, form, done);
    }
    const node = el('div', { class: 'wrap page info-page' },
      el('div', { class: 'info-layout' },
        infoNav('contact'),
        el('article', { class: 'info-body' },
          pageHead('יצירת קשר', 'שאלה על מוצר, הזמנה או משלוח? כתבו לנו, ונחזור אליך.'),
          el('ul', { class: 'contact-routes', role: 'list' },
            el('li', {}, UI.icon('box'), el('span', {}, el('strong', {}, 'כבר הזמנת?'), ' הכי מהיר דרך ', el('a', { href: '#/account/support' }, 'האזור האישי'), ', ליד ההזמנה.')),
            el('li', {}, UI.icon('return'), el('span', {}, el('strong', {}, 'החזרה או ביטול?'), ' כל הפרטים ב', el('a', { href: '#/info/returns' }, 'מדיניות ההחזרות'), '.')),
            el('li', {}, UI.icon('chat'), el('span', {}, el('strong', {}, 'שעות מענה:'), ' א\'–ה\' ', ltr('09:00–18:00'), ', ו\' וערבי חג ', ltr('09:00–13:00'), '. בשבת ובחגים סגור.'))),
          body)));
    return { name: 'info', title: 'יצירת קשר', node };
  }

  function viewInfo(key) {
    if (key === 'contact') return viewContact();
    const page = INFO[key];
    if (!page) return view404();
    const node = el('div', { class: 'wrap page info-page' },
      el('div', { class: 'info-layout' },
        infoNav(key),
        el('article', { class: 'info-body' },
          pageHead(page.title, page.intro),
          page.sections.map(renderInfoSection))));
    return { name: 'info', title: page.title, node };
  }

  function view404() {
    const node = el('div', { class: 'wrap page' },
      el('div', { class: 'empty nf' },
        el('h1', { tabindex: '-1', 'data-focus': '' }, 'העמוד לא נמצא'),
        el('p', {}, 'אולי הקישור השתנה. אפשר להמשיך מכאן:'),
        el('div', { class: 'empty-actions' },
          el('a', { class: 'btn btn-primary', href: '#/' }, 'לעמוד הראשי'),
          el('a', { class: 'btn btn-ghost', href: '#/search' }, 'חיפוש'))));
    return { name: '404', title: 'העמוד לא נמצא', node };
  }

  /* ---------- ניתוב ---------- */
  function parseHash() {
    const raw = location.hash.replace(/^#/u, '') || '/';
    const qi = raw.indexOf('?');
    const path = qi >= 0 ? raw.slice(0, qi) : raw;
    const query = qi >= 0 ? raw.slice(qi + 1) : '';
    let parts;
    try { parts = path.split('/').filter(Boolean).map((p) => decodeURIComponent(p)); } catch (error) { parts = ['__bad__']; }
    return { parts, params: new URLSearchParams(query) };
  }

  function resolve(parts, params) {
    switch (parts[0]) {
      case undefined: return viewHome();
      case 'c': return viewCategory(parts[1]);
      case 'p': return viewProduct(parts[1]);
      case 'search': return viewSearch(params);
      case 'cart': return viewCart();
      case 'checkout': return viewCheckout();
      case 'thanks': return viewThanks(parts[1]);
      case 'account': return viewAccount(parts, params);
      case 'info': return viewInfo(parts[1]);
      default: return view404();
    }
  }

  function markNav(parts) {
    document.querySelectorAll('[data-cat]').forEach((a) => {
      const on = (parts[0] === 'c' && parts[1] === a.dataset.cat)
        || (parts[0] === 'p' && (db.product(parts[1]) || {}).category === a.dataset.cat);
      if (on) a.setAttribute('aria-current', parts[0] === 'c' ? 'page' : 'true'); else a.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-cart-link]').forEach((a) => { if (parts[0] === 'cart') a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.querySelectorAll('[data-account-link]').forEach((a) => { if (parts[0] === 'account') a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }

  function route(opts) {
    const o = opts || {};
    const { parts, params } = parseHash();
    const keepY = window.scrollY;
    const activeKey = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : null;
    checkoutRefresh = null;
    closeMenu(false);
    let view;
    try {
      view = resolve(parts, params);
    } catch (error) {
      view = { name: 'error', title: 'משהו השתבש', node: el('div', { class: 'wrap page' }, el('div', { class: 'empty' }, el('h1', { tabindex: '-1', 'data-focus': '' }, 'משהו השתבש בטעינת העמוד'), el('p', {}, 'נסו לרענן. אם זה חוזר, כתבו לנו.'), el('a', { class: 'btn btn-primary', href: '#/' }, 'לעמוד הראשי'))) };
      if (window.console) console.error(error);
    }
    current = { name: view.name, parts };
    document.body.dataset.route = view.name;
    UI.clear(main).append(view.node);
    document.title = view.rawTitle || `${view.title} · Shon Electronics`;
    markNav(parts);
    if (o.soft) {
      window.scrollTo({ top: keepY, behavior: 'instant' });
      if (activeKey) {
        const again = main.querySelector(`[data-key="${CSS.escape(activeKey)}"]`);
        if (again) again.focus();
      }
      return;
    }
    if (!o.initial || o.focus) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const h = main.querySelector('[data-focus]') || main.querySelector('h1');
      if (h) h.focus({ preventScroll: true });
    }
  }

  db.onChange((change) => {
    updateCartBadge();
    updateAccountLink();
    if (muting) return;
    // הודעות הצ'אט עם הנציג לא משנות את העמוד, ולכן לא מציירים אותו מחדש
    if (change && change.type === 'chat') return;
    if (change && change.type === 'cart' && current.name !== 'cart') {
      if (current.name === 'checkout' && checkoutRefresh) checkoutRefresh();
      return;
    }
    if (current.name === 'checkout') { if (checkoutRefresh) checkoutRefresh(); return; }
    const a = document.activeElement;
    const typing = a && main.contains(a) && /^(INPUT|TEXTAREA)$/u.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'radio' && a.type !== 'number' && a.value;
    if (typing) {
      if (!refreshPending) {
        refreshPending = true;
        UI.toast('יש עדכון חדש בעמוד', { kind: 'warn', ms: 9000, action: { label: 'רענון', run: () => { refreshPending = false; route({ soft: true }); } } });
      }
      return;
    }
    refreshPending = false;
    route({ soft: true });
  });

  window.addEventListener('hashchange', () => route());

  /* ---------- צ'אט "צריכים עזרה?" (WF13 ← מוח סוכן השירות, WF5b) ----------
     כפתור צף + חלון שיח לא חוסם (role=dialog, aria-modal=false), יומן הודעות עם aria-live, Esc סוגר ומחזיר פוקוס לכפתור.
     בלי חיבור, או כשהשרת לא זמין: "הצ'אט לא זמין כרגע" וקישור לטופס יצירת הקשר. אין תשובות מדומות.
     כפתורי נושא בראש החלון: עם חיבור הם שולחים בדיוק את הטקסט של כפתורי התפריט בטלגרם (BUTTONS ב-workflows/src/wf5-guard.js),
     באותו מסלול כמו הקלדה. בלי חיבור הם קישורים לעמודי המידע של החנות */
  // icon = שם אייקון קו מה-sprite שב-store/index.html (בלי אמוג'י: אמוג'י נראה שונה בכל מכשיר, ולא בשפה של המותג).
  // אין כאן נושא "נציג": הכפתור הקבוע "נציג אנושי" בראש החלון עושה את זה, ושני כפתורים לאותו דבר רק מבלבלים
  const CHAT_TOPICS = [
    { key: 'order', icon: 'box', label: 'ההזמנה שלי', send: 'ההזמנה שלי', href: '#/account' },
    { key: 'shipping', icon: 'truck', label: 'משלוחים', send: 'משלוחים', href: '#/info/shipping' },
    { key: 'returns', icon: 'return', label: 'החזרות', send: 'החזרות', href: '#/info/returns' },
    { key: 'warranty', icon: 'shield', label: 'אחריות', send: 'אחריות', href: '#/info/warranty' },
    { key: 'payment', icon: 'card', label: 'תשלום', send: 'תשלום', href: '#/info/terms' }, // אמצעי התשלום והתשלומים: סעיף "תשלום" בתנאי השימוש
    { key: 'faq', icon: 'help', label: 'שאלות נפוצות', view: 'faq' }, // אין עמוד שאלות נפוצות בחנות, ולכן בלי חיבור הכפתור לא מוצג
  ];
  // שאלות ש-docs/rag/10-faq.md עונה עליהן. בלי מילים שהמוח מפרש כבקשה לנציג, להנחה או לבדיקת הזמנה
  const CHAT_FAQ = ['תוך כמה זמן מגיע משלוח?', 'אפשר להחזיר מוצר שנפתח?', 'מה תקופת האחריות?', 'אפשר לשלם בתשלומים?', 'מקבלים חשבונית?'];

  function initChat() {
    const contactHref = '#/info/contact';
    const fab = el('button', { type: 'button', class: 'chat-fab', 'aria-expanded': 'false', 'aria-controls': 'chat-panel' },
      UI.icon('chat'), el('span', { class: 'chat-fab-label' }, 'צריכים עזרה?'));
    const quickTitle = el('p', { id: 'chat-quick-title', class: 'chat-quick-title' });
    const chips = el('div', { class: 'chat-chips' });
    const quick = el('div', { class: 'chat-quick', role: 'group', 'aria-labelledby': 'chat-quick-title' }, quickTitle, chips);
    const log = el('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'השיחה' });
    const status = el('p', { class: 'chat-status', role: 'status' });
    const input = el('textarea', { id: 'chat-input', class: 'chat-input', rows: 1, maxlength: 500, autocomplete: 'off', dir: 'auto', placeholder: 'כתבו הודעה…', 'aria-describedby': 'chat-hint' });
    // שדה בשורה אחת שגדל עם הטקסט (עד הגובה המרבי ב-CSS), כמו בהודעות בטלפון
    const grow = () => { input.style.blockSize = 'auto'; input.style.blockSize = `${input.scrollHeight + 2}px`; };
    input.addEventListener('input', grow);
    const send = el('button', { type: 'submit', class: 'btn btn-primary chat-send' }, UI.icon('send'), el('span', { class: 'sr-only' }, 'שליחה'));
    const form = el('form', { class: 'chat-form', novalidate: true },
      el('label', { for: 'chat-input', class: 'sr-only' }, 'ההודעה שלך'), input, send);
    const hint = el('p', { id: 'chat-hint', class: 'chat-hint' }, 'עונה עוזר אוטומטי לפי המידע של החנות, ויכול לטעות. לא לכתוב כאן פרטי כרטיס אשראי.');
    const title = el('h2', { id: 'chat-title', tabindex: '-1' }, 'צריכים עזרה?');
    const close = el('button', { type: 'button', class: 'icon-btn chat-close', 'aria-label': 'סגירת הצ\'אט' }, UI.icon('close'));
    // "נציג אנושי": כפתור קבוע בראש החלון. קודם שואלים "להעביר?", ואז השיחה עוברת לתיבת "צ'אט חי" במערכת הצוות (CRM)
    const humanBtn = el('button', { type: 'button', class: 'chat-human-btn' }, UI.icon('agent'), el('span', {}, 'נציג אנושי'));
    const humanState = el('p', { class: 'chat-human-state', role: 'status' });
    const endHuman = el('button', { type: 'button', class: 'btn btn-ghost btn-sm chat-human-end' }, 'סיום השיחה עם הנציג');
    const humanBar = el('div', { class: 'chat-human-bar', hidden: true }, humanState, endHuman);
    const fabNews = el('span', { class: 'chat-fab-news', hidden: true }, el('span', { class: 'sr-only' }, 'הודעה חדשה מנציג'));
    fab.append(fabNews);
    const panel = el('section', { id: 'chat-panel', class: 'chat-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'chat-title', hidden: true },
      el('header', { class: 'chat-head' }, title, el('div', { class: 'chat-head-actions' }, humanBtn, close)), humanBar, quick, log, status, form, hint);
    const HINT_BOT = hint.textContent;
    const HINT_HUMAN = 'ההודעות מגיעות לצוות החנות. לא לכתוב כאן פרטי כרטיס אשראי.';
    let greeted = false;
    let busy = false;
    let sent = false;
    let humanId = null; // מזהה השיחה עם הנציג (C-0201) כשהשיחה אצל נציג
    let shown = 0; // כמה הודעות מהשיחה עם הנציג כבר מוצגות ביומן
    const history = []; // ההודעות עם העוזר, כדי שהנציג יראה מה נשאל לפני ההעברה
    // ההודעה שבה העוזר מציע נציג. אחריה מוצגים כפתורי "כן" ו"לא"
    const OFFER = /להעביר לנציג\?|להעביר\?|pass you to an agent\?|Shall I pass/u;

    /* מזהה השיחה בלשונית הזאת: אותו מזהה שנשלח לשרת, ובלי חיבור מזהה מקומי. ככה רענון העמוד מחזיר לשיחה עם הנציג */
    function chatSid() {
      if (api) return `web:${api.chatSessionId()}`;
      let id = '';
      try { id = window.sessionStorage.getItem('aierp.chat.local') || ''; } catch (error) { id = ''; }
      if (!/^[A-Za-z0-9_-]{8,64}$/u.test(id)) {
        id = `l${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
        try { window.sessionStorage.setItem('aierp.chat.local', id); } catch (error) { /* בלי sessionStorage השיחה לא תשוחזר אחרי רענון */ }
      }
      return `web:${id}`;
    }
    /* בטלגרם כותבים /human. באתר יש כפתור, ולכן מחליפים את ההנחיה בתשובות של השרת */
    function webText(s) {
      return String(s)
        .replace(/או לכתוב \/human לנציג/gu, 'או ללחוץ על "נציג אנושי" בראש החלון')
        .replace(/לנציג אנושי כותבים \/human( בכל שלב)?/gu, 'לנציג אנושי לוחצים על "נציג אנושי" בראש החלון')
        .replace(/,? ?or type \/human for an agent/giu, ', or press "נציג אנושי" at the top of the chat')
        .replace(/For a human agent, type \/human( at any time)?/giu, 'For a human agent, press "נציג אנושי" at the top of the chat')
        .replace(/\/human/gu, '"נציג אנושי"');
    }

    function contactLink() {
      return el('a', { href: contactHref, on: { click: () => setOpen(false, false) } }, 'לטופס יצירת הקשר');
    }
    function addMsg(who, body, extra) {
      const label = who === 'me' ? 'אני: ' : who === 'bot' ? 'העוזר: ' : '';
      const msg = el('div', { class: `chat-msg chat-${who}` },
        label ? el('span', { class: 'sr-only' }, label) : null,
        el('p', { dir: 'auto' }, body), extra || null);
      log.append(msg);
      log.scrollTop = log.scrollHeight;
      if (!humanId && (who === 'me' || who === 'bot')) history.push({ from: who === 'me' ? 'customer' : 'bot', text: body });
      return msg;
    }
    function addStaffMsg(m) {
      const msg = el('div', { class: 'chat-msg chat-staff' },
        el('p', { class: 'chat-who' }, UI.icon('agent'), 'נציג החנות', el('span', { class: 'sr-only' }, ': ')),
        el('p', { dir: 'auto' }, m.text));
      log.append(msg);
      log.scrollTop = log.scrollHeight;
    }
    function unavailable(message) {
      addMsg('sys', message || 'העוזר האוטומטי לא זמין כרגע.', el('p', {}, 'אפשר ללחוץ "נציג אנושי" ולכתוב לצוות, או להשאיר פרטים: ', contactLink()));
    }

    /* כפתורי הנושא. בזמן המתנה לתשובה הם aria-disabled ולא disabled, כדי שהפוקוס יישאר על הכפתור שנלחץ */
    function chipFace(icon, label) {
      return [UI.icon(icon), el('span', {}, label)];
    }
    function chipButton(key, face, run, cls) {
      return el('button', {
        type: 'button', class: `chat-chip${cls ? ` ${cls}` : ''}`, dataset: { key }, 'aria-disabled': busy ? 'true' : null,
        on: { click: () => { if (!busy) run(); } },
      }, face);
    }
    function demoLink(t) {
      // אותו עמוד: אין hashchange, ולכן סוגרים ומחזירים פוקוס לכפתור הצף
      return el('a', {
        class: 'chat-chip', href: t.href, dataset: { key: t.key },
        on: { click: (e) => { if (location.hash === t.href) { e.preventDefault(); setOpen(false); } else setOpen(false, false); } },
      }, chipFace(t.icon, t.label));
    }
    function showQuick(view, focusKey) {
      const ready = api && api.isConfigured();
      // אישור המעבר לנציג עובד גם בלי חיבור לשרת: השיחה עם הנציג נשמרת במערכת הצוות שבדפדפן
      const v = ready || view === 'confirm' ? view : 'demo';
      quick.dataset.view = v;
      UI.clear(chips);
      if (v === 'demo') {
        quickTitle.textContent = 'בינתיים, המידע באתר';
        CHAT_TOPICS.filter((t) => t.href).forEach((t) => chips.append(demoLink(t)));
      } else if (v === 'faq') {
        quickTitle.textContent = 'שאלות נפוצות';
        chips.append(chipButton('back', [UI.icon('chev-prev'), el('span', {}, 'חזרה לנושאים')], () => showQuick('topics', 'faq'), 'chat-chip-back'));
        CHAT_FAQ.forEach((q, i) => chips.append(chipButton(`faq${i}`, q, () => sendMessage(q))));
      } else if (v === 'confirm') {
        // "נציג" פותח משימה אמיתית לצוות, ולכן קודם שואלים. הפוקוס עובר ל"לא", האפשרות שלא משנה כלום
        quickTitle.textContent = 'להעביר את השיחה לנציג אנושי?';
        chips.append(
          chipButton('yes', 'כן, להעביר', () => { showQuick('topics'); startHuman(); }, 'chat-chip-yes'),
          chipButton('no', 'לא', () => { showQuick('topics'); humanBtn.focus(); }));
      } else {
        quickTitle.textContent = 'בחרו נושא או כתבו שאלה';
        CHAT_TOPICS.forEach((t) => chips.append(chipButton(t.key, chipFace(t.icon, t.label), () => {
          if (t.view === 'faq') showQuick('faq', 'faq0');
          else sendMessage(t.send);
        })));
      }
      const target = focusKey ? chips.querySelector(`[data-key="${focusKey}"]`) : null;
      if (target) target.focus();
    }

    function setBusy(on) {
      busy = on;
      send.disabled = on;
      if (on) send.setAttribute('aria-busy', 'true'); else send.removeAttribute('aria-busy');
      chips.querySelectorAll('button').forEach((b) => { if (on) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); });
    }

    /* שליחה אחת לכל הדרכים (שדה הטקסט וכפתורי הנושא): הודעת הלקוח ביומן, המתנה, ואז תשובה, הודעת שגיאה או "לא זמין" */
    async function sendMessage(message) {
      if (busy) return;
      setBusy(true);
      addMsg('me', message);
      if (!sent) {
        // אחרי ההודעה הראשונה הנושאים מתכווצים לשורה אחת שנגללת לרוחב
        sent = true;
        quick.classList.add('is-compact');
        if (chips.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      status.textContent = 'העוזר כותב…';
      let r;
      try {
        r = await api.publicCall('chat', { sessionId: api.chatSessionId(), message });
      } catch (error) {
        r = { ok: false, status: 'network' };
      }
      status.textContent = '';
      setBusy(false);
      if (r.ok && typeof r.reply === 'string') {
        if (r.handoff) {
          // השרת פתח משימה לצוות. באתר השיחה ממשיכה מול נציג, בתיבת "צ'אט חי" של מערכת הצוות
          openHuman(true);
          return r;
        }
        const reply = webText(r.reply);
        const meta = [];
        if (Array.isArray(r.source) && r.source.length) meta.push(el('p', { class: 'chat-src' }, 'מקור: ', el('bdi', {}, r.source.join(', '))));
        if (OFFER.test(reply)) meta.push(offerButtons());
        addMsg('bot', reply, meta.length ? meta : null);
      } else if (r.status === 'invalid' || r.status === 'rate_limited') {
        addMsg('sys', r.message);
      } else {
        unavailable();
      }
      return r;
    }

    /* העוזר שאל "להעביר לנציג?": כן ולא בתוך ההודעה עצמה */
    function offerButtons() {
      const box = el('div', { class: 'chat-offer', role: 'group', 'aria-label': 'להעביר לנציג?' });
      const done = () => { box.remove(); input.focus(); };
      box.append(
        el('button', { type: 'button', class: 'chat-chip chat-chip-yes', on: { click: () => { if (busy) return; box.remove(); startHuman(); } } }, UI.icon('agent'), el('span', {}, 'כן, לנציג אנושי')),
        el('button', { type: 'button', class: 'chat-chip', on: { click: () => { done(); addMsg('sys', 'בסדר. אפשר להמשיך לשאול כאן.'); } } }, 'לא, תודה'));
      return box;
    }

    /* מעבר לנציג. עם חיבור: גם השרת פותח משימה לצוות (כמו "נציג" בטלגרם). בכל מקרה השיחה נפתחת בתיבת "צ'אט חי" של מערכת הצוות */
    async function startHuman() {
      if (busy || humanId) return;
      if (api && api.isConfigured()) {
        const r = await sendMessage('נציג');
        if (!humanId) openHuman(Boolean(r && r.ok));
      } else {
        addMsg('me', 'נציג אנושי');
        openHuman(false);
      }
    }
    function openHuman(serverTask) {
      const me = db.session.customer();
      const r = db.openChat({
        sessionId: chatSid(), transcript: history, customerId: me ? me.id : null,
        reason: 'הלקוח ביקש נציג אנושי בצ\'אט באתר',
      });
      if (!r.ok) { addMsg('sys', r.error || 'לא הצלחנו להעביר לנציג. אפשר לנסות שוב, או לכתוב לנו: ', contactLink()); return; }
      humanId = r.chat.id;
      shown = r.existing ? 0 : r.chat.messages.length;
      setHumanMode(true);
      if (!r.existing) {
        addMsg('sys', `העברנו את השיחה לנציג אנושי ✅ מספר השיחה ${r.chat.id}. נציג מהצוות יענה כאן, ואפשר כבר לכתוב לו.`,
          serverTask ? el('p', { class: 'chat-src' }, 'נפתחה גם משימה לצוות במערכת.') : null);
      }
      syncHuman(false);
      input.focus();
    }
    function setHumanMode(on) {
      panel.classList.toggle('is-human', on);
      quick.hidden = on;
      humanBtn.hidden = on;
      humanBar.hidden = !on;
      title.textContent = on ? 'שיחה עם נציג' : 'צריכים עזרה?';
      hint.textContent = on ? HINT_HUMAN : HINT_BOT;
      const ready = api && api.isConfigured();
      form.hidden = on ? false : !ready;
      hint.hidden = on ? false : !ready;
    }
    /* מציג את מה שנוסף לשיחה מאז הפעם הקודמת: הודעות הנציג (גם מלשונית אחרת), ההודעות של הלקוח והודעות המערכת */
    function syncHuman(notify) {
      if (!humanId) return;
      const c = db.chat(humanId);
      if (!c) { humanId = null; setHumanMode(false); showQuick('topics'); return; }
      const fresh = c.messages.slice(shown);
      shown = c.messages.length;
      let staffNew = false;
      fresh.forEach((m) => {
        if (m.from === 'staff') { addStaffMsg(m); staffNew = true; }
        else if (m.from === 'customer') addMsg('me', m.text);
        else if (m.from === 'bot') addMsg('bot', m.text);
        else addMsg('sys', m.text);
      });
      const state = c.status === 'waiting'
        ? `שיחה ${c.id} · ממתינים לנציג`
        : c.status === 'active' ? `שיחה ${c.id} · נציג בשיחה` : `שיחה ${c.id} · הסתיימה`;
      if (humanState.textContent !== state) humanState.textContent = state;
      if (staffNew && notify !== false && panel.hidden) fabNews.hidden = false;
      if (c.status === 'closed') {
        humanId = null;
        setHumanMode(false);
        showQuick('topics');
        addMsg('sys', api && api.isConfigured() ? 'השיחה עם הנציג הסתיימה. אפשר להמשיך לשאול את העוזר.' : 'השיחה עם הנציג הסתיימה.');
      }
    }

    function setOpen(open, returnFocus) {
      panel.hidden = !open;
      fab.setAttribute('aria-expanded', String(open));
      document.body.classList.toggle('chat-open', open);
      if (!open) { if (returnFocus !== false) fab.focus(); return; }
      fabNews.hidden = true;
      if (humanId) {
        // השיחה אצל נציג: בלי כפתורי נושא, ישר לשדה ההודעה
        setHumanMode(true);
        const touchNow = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        if (touchNow) title.focus(); else input.focus();
        return;
      }
      const ready = api && api.isConfigured();
      form.hidden = !ready;
      hint.hidden = !ready;
      showQuick('topics');
      if (!greeted) {
        greeted = true;
        if (ready) addMsg('sys', 'אפשר לשאול על מוצרים, משלוחים, החזרות או הזמנה קיימת.');
        else unavailable();
      }
      // במסך מגע הפוקוס לכותרת ולא לשדה: אחרת המקלדת נפתחת ומסתירה את כפתורי הנושא
      const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      if (ready && !touch) input.focus(); else title.focus();
    }

    fab.addEventListener('click', () => setOpen(panel.hidden));
    close.addEventListener('click', () => setOpen(false));
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); } });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const message = input.value.trim();
      if (!message) { status.textContent = humanId ? 'כתבו הודעה לנציג לפני ששולחים.' : 'כתבו שאלה לפני ששולחים.'; input.focus(); return; }
      if (humanId) {
        // אצל נציג ההודעה לא עוברת לעוזר האוטומטי. היא נשמרת בשיחה, ומופיעה ביומן דרך syncHuman
        const r = db.chatSay(humanId, { from: 'customer', text: message, sessionId: chatSid() });
        if (r.ok) { input.value = ''; grow(); status.textContent = ''; } else status.textContent = r.error || 'ההודעה לא נשלחה. אפשר לנסות שוב.';
        input.focus();
        return;
      }
      input.value = '';
      grow();
      await sendMessage(message);
      input.focus();
    });
    humanBtn.addEventListener('click', () => { if (!busy && !humanId) showQuick('confirm', 'no'); });
    endHuman.addEventListener('click', () => {
      if (!humanId) return;
      db.closeChat(humanId, 'customer');
      const first = chips.querySelector('button, a');
      if (first) first.focus(); else title.focus();
    });
    // הודעות חדשות מהנציג: מאותה לשונית או ממערכת הצוות בלשונית אחרת (אירוע storage)
    db.onChange((change) => {
      if (!humanId) return;
      if (change && (change.type === 'chat' || change.type === 'external')) syncHuman(true);
    });

    // רענון עמוד באמצע שיחה עם נציג: חוזרים לאותה שיחה
    const resume = db.chatBySession(chatSid());
    if (resume) {
      humanId = resume.id;
      shown = 0;
      greeted = true;
      sent = true;
      setHumanMode(true);
      syncHuman(false);
    }

    document.body.append(panel, fab);
  }

  initHeader();
  renderFooter();
  updateCartBadge();
  updateAccountLink();
  initChat();
  route({ initial: true });
  // הזמנות שעוד לא הגיעו לשרת (למשל אחרי חזרה מדף התשלום): ניסיון ברקע, אחת אחרי השנייה
  if (sync && api.isConfigured()) sync.syncPending().catch(() => {});
})();
