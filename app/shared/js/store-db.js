/* Shon Electronics · שכבת הנתונים המשותפת לחנות, לאזור האישי ולמערכת הצוות.
   כל קריאה וכתיבה עוברת כאן, כדי ששני הצדדים יראו את אותו מצב:
   הזמנה שנוצרת בחנות מופיעה אצל הצוות, ושינוי סטטוס אצל הצוות מופיע אצל הלקוח.
   שמירה: localStorage (מפתח se-store-v1). בדפדפן בלי אחסון: זיכרון בלבד, עם אזהרה.
   UMD: עובד בדפדפן (window.StoreDb) וב-Node לבדיקות (require).
   מבנה הזמנה: shipping = עלות המשלוח (מספר), delivery = {method, city, street}.
   תשלום: הזמנה מסומנת "שולמה" רק דרך applyPaymentResult (הודעה מאומתת מספק הסליקה או בדיקה ישירה מולו)
   או דרך confirmBankTransfer (הצוות מאשר העברה בנקאית עם אסמכתה). כל ניסיון נשמר ב-payments, בלי פרטי כרטיס. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StoreDb = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const KEY = 'se-store-v1';
  const CART_KEY = 'se-cart-v1';
  const SESSION_KEY = 'se-session-v1';
  const SCHEMA = 1;
  const RETURN_DAYS = 14;
  // ייצוא וייבוא: קובץ JSON שאפשר לתקן ביד ולהחזיר. גבול גודל, כדי שקובץ שגוי לא יתקע את הדפדפן
  const BACKUP_KIND = 'ai-erp-store';
  const IMPORT_MAX_CHARS = 5000000;

  /* תנועות מלאי: לכל שינוי יש סיבה, כמות, הערה, מי ומתי. sign: 1 נכנס, -1 יוצא, 0 = ספירה (הכמות היא המלאי החדש).
     manual: false = נרשם אוטומטית (הזמנה, ביטול), ולא נבחר ידנית בטופס */
  const STOCK_REASONS = {
    receive: { label: 'קבלת סחורה מספק', sign: 1, manual: true },
    transfer_in: { label: 'העברה מסניף אחר', sign: 1, manual: true },
    repair_back: { label: 'חזרה מתיקון', sign: 1, manual: true },
    transfer_out: { label: 'העברה לסניף אחר', sign: -1, manual: true },
    repair_out: { label: 'שליחה לתיקון', sign: -1, manual: true },
    damaged: { label: 'פגום או אבד', sign: -1, manual: true },
    supplier_return: { label: 'החזרה לספק', sign: -1, manual: true },
    other_out: { label: 'הוצאה אחרת (חובה הערה)', sign: -1, manual: true, noteRequired: true },
    count: { label: 'ספירת מלאי (המלאי בפועל)', sign: 0, manual: true },
    order: { label: 'הזמנה מהאתר', sign: -1, manual: false },
    order_cancel: { label: 'ביטול הזמנה', sign: 1, manual: false },
  };

  const ORDER_STATUS = {
    received: { label: 'התקבלה, ממתינה לתשלום', short: 'התקבלה', open: true, step: 0 },
    paid: { label: 'שולמה', short: 'שולמה', open: true, step: 1 },
    packing: { label: 'בהכנה במחסן', short: 'בהכנה', open: true, step: 2 },
    shipped: { label: 'נשלחה', short: 'נשלחה', open: true, step: 3 },
    delivered: { label: 'נמסרה', short: 'נמסרה', open: false, step: 4 },
    return_requested: { label: 'בקשת החזרה בטיפול', short: 'החזרה', open: true, step: 4 },
    refunded: { label: 'זוכתה', short: 'זוכתה', open: false, step: 4 },
    cancelled: { label: 'בוטלה', short: 'בוטלה', open: false, step: -1 },
  };
  const FLOW_STEPS = ['received', 'paid', 'packing', 'shipped', 'delivered'];
  const TRANSITIONS = {
    received: ['paid', 'cancelled'],
    paid: ['packing', 'cancelled'],
    packing: ['shipped'],
    shipped: ['delivered'],
    delivered: ['return_requested'],
    return_requested: ['refunded', 'delivered'],
    refunded: [],
    cancelled: [],
  };
  const TICKET_STATUS = {
    open: { label: 'פתוחה', open: true },
    waiting: { label: 'ממתינה ללקוח', open: true },
    resolved: { label: 'טופלה', open: false },
  };
  const TICKET_TYPES = {
    return: 'החזרה וביטול',
    warranty: 'אחריות ותיקון',
    delivery: 'משלוח',
    question: 'שאלה על מוצר',
  };
  const TASK_STATUS = {
    open: { label: 'פתוחה', open: true },
    in_progress: { label: 'בטיפול', open: true },
    done: { label: 'הושלמה', open: false },
  };
  const PRIORITY = { high: 'דחוף', normal: 'רגיל', low: 'נמוך' };
  const FLOWS = {
    'order-intake': 'קליטת הזמנות',
    'lead-intake': 'קליטת לידים',
    invoice: 'מסמכי מס',
    'sales-agent': 'סוכן מכירות',
    'support-agent': 'סוכן שירות',
    'error-handler': 'טיפול בתקלות',
    payment: 'סליקה ותשלומים',
  };
  const PAYMENT_STATUS = {
    pending: 'ממתין לתשלום',
    paid: 'שולם',
    failed: 'נדחה',
    cancelled: 'בוטל בדף התשלום',
    expired: 'פג תוקף',
    needs_refund: 'דורש החזר',
    refunded: 'הוחזר',
  };

  /* ---------- כלים ---------- */
  function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
  function text(value) { return value === null || value === undefined ? '' : String(value).trim(); }
  function normEmail(value) { return text(value).toLowerCase(); }
  function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(text(value)); }
  function normPhone(value) {
    const compact = text(value).replace(/[\s().-]/gu, '');
    let local = compact;
    if (/^\+972\d+$/u.test(compact)) local = '0' + compact.slice(4);
    else if (/^972\d+$/u.test(compact)) local = '0' + compact.slice(3);
    if (!/^0(?:5\d|7\d)\d{7}$|^0[2-489]\d{7}$/u.test(local)) return '';
    return local.length === 10 ? `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}` : `${local.slice(0, 2)}-${local.slice(2, 5)}-${local.slice(5)}`;
  }
  function pad(n, width) { return String(n).padStart(width, '0'); }
  function dayStart(date) { const d = new Date(date); d.setHours(0, 0, 0, 0); return d; }
  function addDays(date, days) { const d = new Date(date); d.setDate(d.getDate() + days); return d; }
  function daysBetween(a, b) { return Math.round((dayStart(b) - dayStart(a)) / 86400000); }

  function memoryStorage() {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
      removeItem: (k) => { map.delete(k); },
    };
  }
  function browserStorage() {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        const probe = '__se_probe__';
        globalThis.localStorage.setItem(probe, '1');
        globalThis.localStorage.removeItem(probe);
        return { storage: globalThis.localStorage, persistent: true };
      }
    } catch (error) { /* מצב פרטי או אחסון חסום */ }
    return { storage: memoryStorage(), persistent: false };
  }

  /* ---------- בניית מצב התחלתי מתוך SE_DATA ---------- */
  function resolveDate(value, today, minuteOffset) {
    if (typeof value !== 'string' || !value.startsWith('@today')) return value || null;
    const m = /^@today([+-]\d+)?$/u.exec(value);
    const days = m && m[1] ? Number(m[1]) : 0;
    const d = addDays(dayStart(today), days);
    d.setMinutes(9 * 60 + (minuteOffset % 540));
    return d.toISOString();
  }

  function shippingCost(data, method, subtotal) {
    const m = data.shippingMethods.find((s) => s.id === method) || data.shippingMethods[0];
    if (m.freeAbove && subtotal >= data.freeShippingFrom) return 0;
    return m.price;
  }

  /* תשלומים בכרטיס, תמיד ללא ריבית. המספר המרבי תלוי בסכום ההזמנה: עד 12, ומעל הסף (2,000 ₪) עד 36 */
  function installmentsLimit(data, total) {
    const p = data.installments || {};
    const base = p.max || 1;
    return p.maxAbove && Number(total) > (p.above || Infinity) ? p.maxAbove : base;
  }

  function totals(data, lines, method) {
    const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
    const shipping = lines.length ? shippingCost(data, method, subtotal) : 0;
    const total = subtotal + shipping;
    const vat = Math.round((total - total / (1 + data.vatRate)) * 100) / 100;
    return { subtotal, shipping, total, vat };
  }

  function sameAmount(a, b) {
    return Number.isFinite(Number(a)) && Number.isFinite(Number(b)) && Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
  }

  function trackingNumber(orderId) {
    const digits = orderId.replace(/\D/gu, '');
    return `SEL${pad((Number(digits) * 7919) % 100000000, 8)}IL`;
  }

  function seed(data, now) {
    const today = now();
    const products = data.products.map((p) => clone(p));
    const bySku = Object.fromEntries(products.map((p) => [p.sku, p]));
    const customers = data.customers.map((c, i) => ({
      ...clone(c),
      since: resolveDate(c.since, today, i * 37),
      marketingAt: c.marketing ? resolveDate(c.since, today, i * 37) : null,
    }));
    let invoiceNo = 40100;
    const payments = [];
    const processedTx = {};
    const orders = data.orders.map((o, i) => {
      const createdAt = resolveDate(o.createdAt, today, i * 53);
      const lines = o.lines.map(([sku, qty]) => ({ sku, qty, price: bySku[sku].price, name: bySku[sku].name }));
      const t = totals(data, lines, o.shipping.method);
      const paidAt = o.payment.paidAt ? resolveDate(o.payment.paidAt, today, i * 53 + 25) : null;
      const step = (status) => FLOW_STEPS.indexOf(status);
      const target = ['return_requested', 'refunded'].includes(o.status) ? 'delivered' : o.status;
      const timeline = [{ at: createdAt, status: 'received', by: 'customer' }];
      if (o.status === 'cancelled') {
        timeline.push({ at: resolveDate(o.createdAt, today, i * 53 + 180), status: 'cancelled', by: 'sales', note: o.note || '' });
      } else {
        const base = new Date(paidAt || createdAt);
        FLOW_STEPS.slice(1).forEach((s, k) => {
          if (step(s) <= step(target)) {
            const at = k === 0 ? paidAt : addDays(base, k === 1 ? 0 : k === 2 ? 1 : 2 + (i % 2)).toISOString();
            timeline.push({ at: k === 1 ? new Date(new Date(paidAt).getTime() + 3 * 3600000).toISOString() : at, status: s, by: s === 'paid' ? 'system' : 'ops' });
          }
        });
        if (o.status === 'return_requested' || o.status === 'refunded') {
          const last = timeline[timeline.length - 1].at;
          timeline.push({ at: addDays(new Date(last), 2).toISOString(), status: 'return_requested', by: 'customer' });
          if (o.status === 'refunded') timeline.push({ at: addDays(new Date(last), 6).toISOString(), status: 'refunded', by: 'manager', note: o.note || '' });
        }
      }
      const customer = customers.find((c) => c.id === o.customerId);
      const order = {
        id: o.id,
        customerId: o.customerId,
        createdAt,
        status: o.status,
        lines,
        delivery: { method: o.shipping.method, city: o.shipping.city, street: '' },
        payment: {
          method: o.payment.method,
          status: o.status === 'refunded' ? 'refunded' : paidAt ? 'paid' : o.status === 'cancelled' ? 'cancelled' : 'pending',
          paidAt,
          installments: o.payment.installments || 1,
          txId: null,
          ref: null,
        },
        ...t,
        documents: [],
        tracking: null,
        timeline,
        note: o.note || '',
      };
      if (paidAt) {
        invoiceNo += 1;
        order.documents.push({ number: String(invoiceNo), type: customer && customer.type === 'B2B' ? 'חשבונית מס' : 'חשבונית מס-קבלה', issuedAt: paidAt, amount: t.total });
        const num = Number(o.id.replace(/\D/gu, ''));
        const bank = o.payment.method === 'bank';
        const providerRef = bank ? pad((num * 7919) % 1000000, 6) : `SIM-${((num * 48271) % 0xFFFFFF).toString(16).toUpperCase().padStart(6, '0')}A1`;
        const txId = bank ? `BANK-${o.id}-1` : `TX-${((num * 69621) % 0xFFFFFF).toString(16).toUpperCase().padStart(6, '0')}C7`;
        payments.push({
          id: `PAY-${pad(payments.length + 1, 4)}`, orderId: o.id, provider: bank ? 'bank' : 'sim', providerRef, txId,
          amount: t.total, currency: 'ILS', status: o.status === 'refunded' ? 'refunded' : 'paid', method: o.payment.method,
          installments: o.payment.installments || 1, idempotencyKey: bank ? `bank:${o.id}:1` : `pay:${o.id}:1`,
          createdAt: paidAt, confirmedAt: paidAt, confirmedBy: bank ? 'staff:sales' : 'provider',
        });
        processedTx[txId] = 'paid';
        order.payment.txId = txId;
        order.payment.ref = providerRef;
      }
      if (o.status === 'refunded') {
        invoiceNo += 1;
        order.documents.push({ number: String(invoiceNo), type: 'חשבונית זיכוי', issuedAt: timeline[timeline.length - 1].at, amount: -t.total });
      }
      if (step(target) >= step('shipped')) order.tracking = { number: trackingNumber(o.id), carrier: 'שליחויות' };
      return order;
    });
    const tickets = data.tickets.map((t, i) => ({
      ...clone(t),
      createdAt: resolveDate(t.createdAt, today, i * 41),
      messages: t.messages.map((m, k) => ({ ...m, at: resolveDate(m.at, today, i * 41 + k * 30 + 5) })),
    }));
    const tasks = data.tasks.map((t, i) => ({ ...clone(t), due: resolveDate(t.due, today, i * 11).slice(0, 10), createdAt: resolveDate('@today-1', today, i * 7) }));
    const automations = data.automations.map((a, i) => ({ id: `AUT-${pad(900 + i, 4)}`, ...clone(a), at: resolveDate(a.at, today, 400 - i * 29) }));
    return {
      schema: SCHEMA,
      dataVersion: data.version,
      seededAt: today.toISOString(),
      products,
      customers,
      orders,
      payments,
      processedTx,
      tickets,
      chats: [],
      tasks,
      automations,
      stockMoves: [],
      counters: {
        order: Math.max(...orders.map((o) => Number(o.id.replace(/\D/gu, '')))),
        invoice: invoiceNo,
        customer: customers.length,
        ticket: 3100 + tickets.length,
        chat: 200,
        task: 500 + tasks.length,
        automation: 900 + automations.length,
        payment: payments.length,
      },
      requests: {},
      // טביעות סיסמה של לקוחות, בנפרד מכרטיס הלקוח, כדי שלא יופיעו במסכים או בייצוא
      credentials: clone(((data.logins || {}).customers) || {}),
      pendingSignIn: null,
    };
  }

  function authCore() {
    if (typeof globalThis !== 'undefined' && globalThis.AuthCore) return globalThis.AuthCore;
    try { return typeof require === 'function' ? require('./auth-core.js') : null; } catch (error) { return null; }
  }
  function validCred(c) {
    return !!c && typeof c === 'object' && c.alg === 'pbkdf2-sha256' && Number.isInteger(c.iter) && /^[0-9a-f]{32}$/u.test(c.salt) && /^[0-9a-f]{64}$/u.test(c.hash);
  }

  /* בלוק מספרי ההזמנה בכל דפדפן: מ-100,000 עד 8,899,999, ומשאיר מקום להזמנות הבאות עד 7 ספרות */
  const ORDER_BLOCK = Object.freeze({ min: 100000, span: 8800000 });

  /* ---------- יצירת מסד ---------- */
  function createStoreDb(options) {
    const settings = options || {};
    const data = settings.data || (typeof globalThis !== 'undefined' ? globalThis.SE_DATA : null);
    if (!data) throw new Error('SE_DATA לא נטען');
    const picked = settings.storage ? { storage: settings.storage, persistent: true } : browserStorage();
    const storage = picked.storage;
    const now = settings.now || (() => new Date());
    const random = settings.random || Math.random;
    const listeners = new Set();
    let warning = picked.persistent ? null : 'memory';
    let state = load();

    function load() {
      let raw = null;
      try { raw = storage.getItem(KEY); } catch (error) { warning = 'storage'; }
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.schema === SCHEMA && Array.isArray(parsed.orders) && parsed.dataVersion === data.version) return parsed;
          if (parsed && parsed.schema === SCHEMA && parsed.dataVersion !== data.version) warning = 'reseeded';
          else warning = 'corrupt';
        } catch (error) {
          warning = 'corrupt';
        }
        // שומרים עותק של מה שהיה, לפני שמתחילים מחדש
        try { storage.setItem(`${KEY}-backup`, raw); } catch (error) { /* אין מקום */ }
      }
      const fresh = seed(data, now);
      write(fresh);
      return fresh;
    }

    function write(next) {
      try {
        storage.setItem(KEY, JSON.stringify(next));
        return true;
      } catch (error) {
        warning = 'storage';
        return false;
      }
    }

    function commit(next, change) {
      state = next;
      const ok = write(state);
      listeners.forEach((fn) => { try { fn(change || {}); } catch (error) { /* מאזין שבור לא עוצר את השאר */ } });
      return ok;
    }

    function refresh() {
      try {
        const raw = storage.getItem(KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.schema === SCHEMA) state = parsed;
        }
      } catch (error) { /* נשארים עם המצב הקיים */ }
      return state;
    }

    function onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    if (typeof globalThis !== 'undefined' && typeof globalThis.addEventListener === 'function' && picked.persistent && !settings.storage) {
      globalThis.addEventListener('storage', (event) => {
        if (event.key === KEY || event.key === CART_KEY || event.key === SESSION_KEY) {
          refresh();
          listeners.forEach((fn) => { try { fn({ type: 'external', key: event.key }); } catch (error) { /* */ } });
        }
      });
    }

    function nextId(next, counter, prefix, width) {
      next.counters[counter] += 1;
      return `${prefix}${pad(next.counters[counter], width)}`;
    }

    function log(next, flow, status, textValue, ref) {
      const id = nextId(next, 'automation', 'AUT-', 4);
      next.automations.unshift({ id, at: now().toISOString(), flow, status, text: textValue, ref: ref || null });
      next.automations = next.automations.slice(0, 200);
    }

    function addTaskTo(next, task) {
      const id = nextId(next, 'task', 'TSK-', 3);
      const created = { id, status: 'open', priority: 'normal', role: 'sales', related: null, ...task, createdAt: now().toISOString() };
      if (!created.due) created.due = now().toISOString().slice(0, 10);
      next.tasks.unshift(created);
      return created;
    }

    /* רישום תנועת מלאי בתוך next (לפני commit). before/after נשמרים כדי שאפשר יהיה לשחזר מה קרה */
    function addMoveTo(next, move) {
      if (!Array.isArray(next.stockMoves)) next.stockMoves = [];
      next.counters.stockMove = (Number(next.counters.stockMove) || 0) + 1;
      const rec = { id: `STM-${pad(next.counters.stockMove, 4)}`, at: now().toISOString(), note: '', by: 'system', ref: null, ...move };
      next.stockMoves.unshift(rec);
      next.stockMoves = next.stockMoves.slice(0, 500);
      return rec;
    }

    /* ---------- קריאה ---------- */
    const read = {
      snapshot: () => clone(state),
      warning: () => warning,
      categories: () => clone(data.categories),
      shippingMethods: () => clone(data.shippingMethods),
      paymentMethods: () => clone(data.paymentMethods),
      roles: () => clone(data.roles),
      products: (filter) => {
        const f = filter || {};
        return clone(state.products.filter((p) => (!f.category || p.category === f.category) && (!f.brand || p.brand === f.brand)));
      },
      product: (sku) => clone(state.products.find((p) => p.sku === sku) || null),
      customers: () => clone(state.customers),
      customer: (id) => clone(state.customers.find((c) => c.id === id) || null),
      customerByEmail: (email) => clone(state.customers.find((c) => normEmail(c.email) === normEmail(email)) || null),
      orders: () => clone(state.orders),
      order: (id) => clone(state.orders.find((o) => o.id === id) || null),
      ordersFor: (customerId) => clone(state.orders.filter((o) => o.customerId === customerId)),
      payments: () => clone(state.payments),
      paymentsFor: (orderId) => clone(state.payments.filter((p) => p.orderId === orderId)),
      // בלי סכום: המספר המרבי האפשרי בכלל. עם סכום: המספר המרבי להזמנה בסכום הזה
      installmentsMax: (total) => (total === undefined ? Math.max((data.installments && data.installments.max) || 1, (data.installments && data.installments.maxAbove) || 1) : installmentsLimit(data, total)),
      // תיק תמונות: התוכנית הקבועה, ומה שנבחר לכל מוצר (מקור מועדף, מה מציגים בחנות, הערה)
      mediaPlan: () => clone(data.media || { sources: [], shots: {} }),
      mediaChoices: () => clone(state.mediaChoices || {}),
      mediaChoice: (sku) => clone((state.mediaChoices || {})[sku] || null),
      hasPhoto: (sku) => (data.images || []).includes(sku),
      imageSource: (sku) => ((data.images || []).includes(sku) ? ((data.imageSource || {})[sku] || 'photo') : null),
      installmentsPolicy: () => ({ max: (data.installments && data.installments.max) || 1, maxAbove: (data.installments && data.installments.maxAbove) || 0, above: (data.installments && data.installments.above) || 0 }),
      tickets: () => clone(state.tickets),
      ticketsFor: (customerId) => clone(state.tickets.filter((t) => t.customerId === customerId)),
      tasks: () => clone(state.tasks),
      automations: () => clone(state.automations),
      stockReasons: () => clone(STOCK_REASONS),
      stockMoves: (sku) => clone((Array.isArray(state.stockMoves) ? state.stockMoves : []).filter((m) => !sku || m.sku === sku)),
      // כל מסמכי המס מכל ההזמנות, מהחדש לישן: חשבונית מס, חשבונית מס-קבלה וחשבונית זיכוי
      documents: () => clone(state.orders.flatMap((o) => (o.documents || []).map((d) => ({ ...d, orderId: o.id, customerId: o.customerId, orderStatus: o.status, paymentMethod: o.payment && o.payment.method })))
        .sort((a, b) => String(b.issuedAt).localeCompare(String(a.issuedAt)) || Number(b.number) - Number(a.number))),
      allowedNext: (status) => (TRANSITIONS[status] || []).slice(),
      returnWindow(order) {
        const delivered = (order.timeline || []).filter((e) => e.status === 'delivered').pop();
        if (!delivered) return { eligible: false, reason: 'not_delivered', daysLeft: null };
        const daysLeft = RETURN_DAYS - daysBetween(new Date(delivered.at), now());
        return { eligible: daysLeft >= 0 && order.status === 'delivered', reason: daysLeft >= 0 ? null : 'expired', daysLeft: Math.max(daysLeft, 0) };
      },
    };

    /* ---------- סל קניות ---------- */
    function cartRead() {
      try {
        const parsed = JSON.parse(storage.getItem(CART_KEY) || '[]');
        return Array.isArray(parsed) ? parsed.filter((l) => l && typeof l.sku === 'string' && Number.isInteger(l.qty) && l.qty > 0) : [];
      } catch (error) { return []; }
    }
    function cartWrite(lines) {
      try { storage.setItem(CART_KEY, JSON.stringify(lines)); } catch (error) { warning = 'storage'; }
      listeners.forEach((fn) => { try { fn({ type: 'cart' }); } catch (error) { /* */ } });
      return lines;
    }
    const cart = {
      lines: () => cartRead(),
      count: () => cartRead().reduce((n, l) => n + l.qty, 0),
      add(sku, qty) {
        const p = state.products.find((x) => x.sku === sku);
        if (!p) return { ok: false, error: 'המוצר לא נמצא' };
        const lines = cartRead();
        const line = lines.find((l) => l.sku === sku);
        const wanted = (line ? line.qty : 0) + (qty || 1);
        const max = p.preorder ? 5 : Math.min(p.stock, 5);
        if (max <= 0) return { ok: false, error: 'המוצר אזל מהמלאי' };
        if (line) line.qty = Math.min(wanted, max); else lines.push({ sku, qty: Math.min(wanted, max) });
        cartWrite(lines);
        return { ok: true, capped: wanted > max, max };
      },
      setQty(sku, qty) {
        const lines = cartRead();
        const line = lines.find((l) => l.sku === sku);
        if (!line) return { ok: false };
        const p = state.products.find((x) => x.sku === sku);
        const max = p ? (p.preorder ? 5 : Math.min(p.stock, 5)) : 0;
        if (qty <= 0) return cart.remove(sku);
        line.qty = Math.max(1, Math.min(qty, max));
        cartWrite(lines);
        return { ok: true, capped: qty > max, max };
      },
      remove(sku) { cartWrite(cartRead().filter((l) => l.sku !== sku)); return { ok: true }; },
      clear() { cartWrite([]); return { ok: true }; },
      summary(method) {
        const lines = cartRead().map((l) => {
          const p = state.products.find((x) => x.sku === l.sku);
          return p ? { sku: l.sku, qty: l.qty, price: p.price, name: p.name, brand: p.brand, category: p.category, preorder: !!p.preorder, inEar: !!p.inEar } : null;
        }).filter(Boolean);
        return { lines, ...totals(data, lines, method || 'courier'), freeShippingFrom: data.freeShippingFrom };
      },
    };

    /* ---------- התחברות (מקומית, לפרויקט) ----------
       הסיסמה נבדקת מול טביעה (auth-core.js). אחרי 5 ניסיונות שגויים לאותו משתמש יש נעילה של דקה */
    const limiter = (() => {
      const Auth = authCore();
      return Auth ? Auth.createLimiter(storage, 'se-auth-v1', now) : { check: () => ({ locked: false }), fail() {}, reset() {} };
    })();
    function sessionRead() {
      try { return JSON.parse(storage.getItem(SESSION_KEY) || '{}') || {}; } catch (error) { return {}; }
    }
    function sessionWrite(next) {
      try { storage.setItem(SESSION_KEY, JSON.stringify(next)); } catch (error) { warning = 'storage'; }
      listeners.forEach((fn) => { try { fn({ type: 'session' }); } catch (error) { /* */ } });
    }
    const session = {
      customer: () => {
        const s = sessionRead();
        return s.customerId ? read.customer(s.customerId) : null;
      },
      async signIn(email, password) {
        const Auth = authCore();
        if (!Auth) return { ok: false, error: 'הכניסה לא זמינה בדפדפן הזה' };
        if (!validEmail(email)) return { ok: false, field: 'email', error: 'נא לכתוב מייל תקין, למשל name@domain.co.il' };
        if (!text(password)) return { ok: false, field: 'password', error: 'נא לכתוב סיסמה' };
        const id = `c:${normEmail(email)}`;
        const lock = limiter.check(id);
        if (lock.locked) return { ok: false, locked: true, error: `יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${Math.ceil(lock.retryInMs / 1000)} שניות.` };
        const c = state.customers.find((x) => normEmail(x.email) === normEmail(email));
        const cred = c && state.credentials ? state.credentials[c.id] : null;
        const ok = await Auth.verify(password, cred);
        if (!c || !ok) { limiter.fail(id); return { ok: false, error: 'המייל או הסיסמה לא נכונים' }; }
        limiter.reset(id);
        sessionWrite({ ...sessionRead(), customerId: c.id, at: now().toISOString() });
        return { ok: true, customer: clone(c) };
      },
      /* כניסה אוטומטית אחרי הזמנה, רק למי שפתח חשבון חדש בהזמנה הזאת (לפי מזהה הבקשה של הקופה) */
      signInAfterOrder(requestId) {
        const p = state.pendingSignIn;
        if (!p || !requestId || p.requestId !== requestId) return { ok: false };
        const next = clone(state);
        next.pendingSignIn = null;
        commit(next, { type: 'session' });
        sessionWrite({ ...sessionRead(), customerId: p.customerId, at: now().toISOString() });
        return { ok: true, customer: read.customer(p.customerId) };
      },
      hasPassword: (customerId) => !!(state.credentials && state.credentials[customerId]),
      signOut() { const s = sessionRead(); delete s.customerId; sessionWrite(s); return { ok: true }; },
      // צוות מחובר רק אחרי כניסה עם סיסמה (יש staffUser). session ישן בלי משתמש נחשב יציאה
      staff: () => { const s = sessionRead(); return s.staffUser && s.staffRole ? s.staffRole : null; },
      async staffSignIn(username, password) {
        const Auth = authCore();
        if (!Auth) return { ok: false, error: 'הכניסה לא זמינה בדפדפן הזה' };
        const user = text(username).toLowerCase();
        if (!user) return { ok: false, field: 'username', error: 'נא לכתוב שם משתמש' };
        if (!text(password)) return { ok: false, field: 'password', error: 'נא לכתוב סיסמה' };
        const id = `s:${user}`;
        const lock = limiter.check(id);
        if (lock.locked) return { ok: false, locked: true, error: `יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${Math.ceil(lock.retryInMs / 1000)} שניות.` };
        const acct = (((data.logins || {}).staff) || []).find((a) => a.username === user);
        // רווח בתחילת הסיסמה או בסופה (מקלדות טלפון מוסיפות לפעמים) לא נחשב. סיסמאות הצוות בלי רווחים
        const ok = await Auth.verify(text(password), acct ? acct.cred : null);
        if (!acct || !ok || !data.roles.some((r) => r.id === acct.role)) { limiter.fail(id); return { ok: false, error: 'שם המשתמש או הסיסמה לא נכונים' }; }
        limiter.reset(id);
        sessionWrite({ ...sessionRead(), staffRole: acct.role, staffUser: acct.username });
        return { ok: true, role: acct.role, username: acct.username };
      },
      staffUser: () => sessionRead().staffUser || null,
      staffSignOut() { const s = sessionRead(); delete s.staffRole; delete s.staffUser; sessionWrite(s); return { ok: true }; },
    };

    /* ---------- כתיבה ---------- */
    function validateCheckout(input) {
      const errors = {};
      const name = text(input.name);
      if (name.length < 2) errors.name = 'נא לכתוב שם מלא';
      if (!validEmail(input.email)) errors.email = 'נא לכתוב מייל תקין, למשל name@domain.co.il';
      if (!normPhone(input.phone)) errors.phone = 'נא לכתוב טלפון ישראלי, למשל 050-1234567';
      if (text(input.city).length < 2) errors.city = 'נא לכתוב עיר';
      const method = data.shippingMethods.find((m) => m.id === input.shippingMethod);
      if (!method) errors.shippingMethod = 'נא לבחור שיטת משלוח';
      if (method && method.id !== 'locker' && text(input.street).length < 3) errors.street = 'נא לכתוב רחוב ומספר בית';
      if (!data.paymentMethods.some((m) => m.id === input.paymentMethod)) errors.paymentMethod = 'נא לבחור אמצעי תשלום';
      if (input.paymentMethod === 'card' && input.installments !== undefined) {
        const n = Number(input.installments);
        if (!Number.isInteger(n) || n < 1 || n > read.installmentsMax()) errors.installments = `אפשר לבחור בין 1 ל-${read.installmentsMax()} תשלומים`;
      }
      if (!input.acceptTerms) errors.acceptTerms = 'כדי להמשיך יש לאשר את תנאי השימוש ומדיניות הביטולים';
      return errors;
    }

    function placeOrder(input) {
      const payload = input || {};
      const requestId = text(payload.requestId);
      if (requestId && state.requests[requestId]) {
        return { ok: true, order: read.order(state.requests[requestId]), repeated: true };
      }
      const errors = validateCheckout(payload);
      const lines = (payload.lines || cart.lines()).map((l) => {
        const p = state.products.find((x) => x.sku === l.sku);
        return p ? { sku: p.sku, qty: Math.max(1, Math.floor(Number(l.qty) || 1)), price: p.price, name: p.name, preorder: !!p.preorder } : null;
      }).filter(Boolean);
      if (!lines.length) errors.lines = 'הסל ריק';
      if (lines.length && !errors.installments && payload.paymentMethod === 'card' && payload.installments !== undefined) {
        const limit = installmentsLimit(data, totals(data, lines, payload.shippingMethod).total);
        if (Number(payload.installments) > limit) errors.installments = `בהזמנה בסכום הזה אפשר לחלק עד ${limit} תשלומים`;
      }
      lines.forEach((l) => {
        const p = state.products.find((x) => x.sku === l.sku);
        if (!p.preorder && l.qty > p.stock) errors.lines = `נשארו רק ${p.stock} יחידות של ${p.name}`;
      });
      if (Object.keys(errors).length) return { ok: false, errors };

      const next = clone(state);
      const email = normEmail(payload.email);
      let customer = next.customers.find((c) => normEmail(c.email) === email);
      let isNewCustomer = false;
      if (!customer) {
        isNewCustomer = true;
        customer = {
          id: nextId(next, 'customer', 'CUST-', 4),
          name: text(payload.name),
          email,
          phone: normPhone(payload.phone),
          type: text(payload.company) ? 'B2B' : 'B2C',
          company: text(payload.company) || undefined,
          city: text(payload.city),
          since: now().toISOString(),
          marketing: !!payload.marketing,
          marketingAt: payload.marketing ? now().toISOString() : null,
        };
        next.customers.push(customer);
      } else {
        // לקוח קיים: משלימים פרטים חסרים בלבד, לא דורסים
        if (!customer.phone) customer.phone = normPhone(payload.phone);
        if (!customer.city) customer.city = text(payload.city);
        if (payload.marketing && !customer.marketing) { customer.marketing = true; customer.marketingAt = now().toISOString(); }
      }

      // מספר הזמנה בחנות: כל דפדפן מקבל בלוק אקראי משלו (6–7 ספרות), כדי ששני מבקרים חדשים לא ישלחו ל-WF13
      // את אותו SE. WF13 דוחה SE שכבר שמור להזמנה אחרת (conflict), ומקבל SE-0000 עד SE-0000000
      if (!(next.counters.order >= ORDER_BLOCK.min)) next.counters.order = ORDER_BLOCK.min + Math.floor(random() * ORDER_BLOCK.span);
      const id = `SE-${next.counters.order + 1}`;
      next.counters.order += 1;
      // מספר התשלומים נקבע בקופה ונשמר בהזמנה. דף הספק לא יכול לשנות אותו
      const installments = payload.paymentMethod === 'card' ? Number(payload.installments) || 1 : 1;
      const t = totals(data, lines, payload.shippingMethod);
      const createdAt = now().toISOString();
      const order = {
        id,
        customerId: customer.id,
        createdAt,
        status: 'received',
        lines: lines.map(({ preorder, ...l }) => (preorder ? { ...l, preorder: true } : l)),
        delivery: { method: payload.shippingMethod, city: text(payload.city), street: text(payload.street) },
        payment: { method: payload.paymentMethod, status: 'pending', paidAt: null, installments, txId: null, ref: null },
        ...t,
        documents: [],
        tracking: null,
        timeline: [{ at: createdAt, status: 'received', by: 'customer' }],
        note: text(payload.notes),
      };
      next.orders.unshift(order);
      lines.forEach((l) => {
        const p = next.products.find((x) => x.sku === l.sku);
        if (!p.preorder) {
          const before = p.stock;
          p.stock = Math.max(0, p.stock - l.qty);
          addMoveTo(next, { sku: p.sku, reason: 'order', delta: p.stock - before, before, after: p.stock, by: 'customer', ref: id });
        }
      });
      if (requestId) next.requests[requestId] = id;
      // סיסמה מהקופה נשמרת רק לחשבון חדש. לחשבון קיים לא מחליפים סיסמה מהקופה
      if (isNewCustomer && validCred(payload.cred)) { next.credentials = next.credentials || {}; next.credentials[customer.id] = clone(payload.cred); }
      // כניסה אוטומטית אחרי ההזמנה רק לחשבון שנפתח בה. לחשבון קיים נכנסים עם סיסמה
      next.pendingSignIn = isNewCustomer && requestId ? { requestId, customerId: customer.id } : null;

      if (payload.paymentMethod === 'bank') addTaskTo(next, { title: `לשלוח פרטי העברה בנקאית להזמנה ${id} ולאשר כשההעברה נקלטת`, priority: 'high', role: 'sales', related: { type: 'order', id } });
      else addTaskTo(next, { title: `לעקוב אחרי התשלום בהזמנה ${id} אם לא הושלם היום`, priority: 'normal', role: 'sales', related: { type: 'order', id } });
      log(next, 'order-intake', 'ok', `הזמנה ${id} נקלטה${isNewCustomer ? ' ונפתח כרטיס לקוח חדש' : ' ושויכה ללקוח קיים'}`, id);
      lines.filter((l) => l.preorder).forEach((l) => log(next, 'order-intake', 'warning', `${l.name} בהזמנה מוקדמת. נדרש תיאום מועד אספקה`, id));

      commit(next, { type: 'order', id });
      if (!payload.lines) cart.clear();
      return { ok: true, order: read.order(id), customer: clone(customer), isNewCustomer };
    }

    /* סימון "שולמה": מסמך מס, סגירת משימות תשלום ופתיחת משימת אריזה. נקרא רק מתוך מסלולי התשלום המאומתים */
    function markPaid(next, order, at, by, pay) {
      const id = order.id;
      const customer = next.customers.find((c) => c.id === order.customerId);
      order.payment.status = 'paid';
      order.payment.paidAt = at;
      order.payment.txId = pay.txId;
      order.payment.ref = pay.providerRef;
      order.status = 'paid';
      order.timeline.push({ at, status: 'paid', by, note: pay.note || '' });
      next.counters.invoice += 1;
      const doc = { number: String(next.counters.invoice), type: customer && customer.type === 'B2B' ? 'חשבונית מס' : 'חשבונית מס-קבלה', issuedAt: at, amount: order.total };
      order.documents.push(doc);
      order.timeline.push({ at, status: 'paid', by: 'system', title: `הופקה ${doc.type} ${doc.number}` });
      log(next, 'invoice', 'ok', `הופקה ${doc.type} מס' ${doc.number} להזמנה ${id}`, id);
      next.tasks.forEach((t) => { if (t.related && t.related.id === id && t.status !== 'done' && /תשלום|העברה/u.test(t.title)) t.status = 'done'; });
      addTaskTo(next, { title: `לארוז ולמסור לשליח את הזמנה ${id}`, role: 'ops', related: { type: 'order', id } });
      return doc;
    }

    function updateOrderStatus(id, status, meta) {
      const info = meta || {};
      const next = clone(state);
      const order = next.orders.find((o) => o.id === id);
      if (!order) return { ok: false, error: 'ההזמנה לא נמצאה' };
      if (!(TRANSITIONS[order.status] || []).includes(status)) {
        return { ok: false, error: `אי אפשר לעבור מ"${ORDER_STATUS[order.status].short}" ל"${(ORDER_STATUS[status] || {}).short || status}"` };
      }
      if (status === 'paid') {
        return { ok: false, error: order.payment.method === 'bank' ? 'העברה בנקאית מאושרת עם אסמכתה (confirmBankTransfer)' : 'תשלום בכרטיס, Bit או ארנק מסומן רק אחרי אישור מאומת מספק הסליקה' };
      }
      const at = now().toISOString();
      if (status === 'shipped') {
        order.tracking = { number: trackingNumber(id), carrier: 'שליחויות' };
        next.tasks.forEach((t) => { if (t.related && t.related.id === id && t.status !== 'done' && /לארוז/u.test(t.title)) t.status = 'done'; });
      }
      if (status === 'cancelled') {
        order.lines.forEach((l) => {
          const p = next.products.find((x) => x.sku === l.sku);
          if (p && !l.preorder) {
            const before = p.stock;
            p.stock += l.qty;
            addMoveTo(next, { sku: p.sku, reason: 'order_cancel', delta: l.qty, before, after: p.stock, by: info.by || 'staff', ref: id });
          }
        });
        if (order.payment.status === 'paid') {
          next.counters.invoice += 1;
          order.documents.push({ number: String(next.counters.invoice), type: 'חשבונית זיכוי', issuedAt: at, amount: -order.total });
          order.payment.status = 'refunded';
          next.payments.forEach((x) => { if (x.orderId === id && x.status === 'paid') x.status = 'refunded'; });
        } else {
          order.payment.status = 'cancelled';
          next.payments.forEach((x) => { if (x.orderId === id && x.status === 'pending') x.status = 'cancelled'; });
        }
        next.tasks.forEach((t) => { if (t.related && t.related.id === id && t.status !== 'done') t.status = 'done'; });
      }
      if (status === 'refunded') {
        order.payment.status = 'refunded';
        next.payments.forEach((x) => { if (x.orderId === id && x.status === 'paid') x.status = 'refunded'; });
        next.counters.invoice += 1;
        order.documents.push({ number: String(next.counters.invoice), type: 'חשבונית זיכוי', issuedAt: at, amount: -order.total });
        log(next, 'invoice', 'ok', `הופקה חשבונית זיכוי להזמנה ${id}`, id);
      }
      order.status = status;
      order.timeline.push({ at, status, by: info.by || 'staff', note: text(info.note) });
      commit(next, { type: 'order', id });
      return { ok: true, order: read.order(id) };
    }

    /* ---------- תשלומים ---------- */
    function recordPaymentStart(input) {
      const p = input || {};
      const existing = state.payments.find((x) => x.idempotencyKey === p.idempotencyKey);
      if (existing) return { ok: true, repeated: true, payment: clone(existing) };
      const next = clone(state);
      const order = next.orders.find((o) => o.id === p.orderId);
      if (!order) return { ok: false, error: 'not_found', message: 'ההזמנה לא נמצאה' };
      if (order.status !== 'received') return { ok: false, error: 'not_payable', message: 'ההזמנה כבר לא ממתינה לתשלום' };
      const id = nextId(next, 'payment', 'PAY-', 4);
      const rec = {
        id, orderId: order.id, provider: p.provider, providerRef: p.providerRef, txId: null,
        amount: order.total, currency: 'ILS', status: 'pending', method: order.payment.method, installments: p.installments || 1,
        idempotencyKey: p.idempotencyKey, createdAt: now().toISOString(), confirmedAt: null, confirmedBy: null,
      };
      next.payments.unshift(rec);
      order.payment.ref = p.providerRef;
      order.payment.installments = rec.installments;
      log(next, 'payment', 'ok', `נפתח דף תשלום להזמנה ${order.id} (${rec.providerRef})`, order.id);
      commit(next, { type: 'payment', id: order.id });
      return { ok: true, repeated: false, payment: clone(rec) };
    }

    function closePaymentAttempt(paymentId, status) {
      const next = clone(state);
      const rec = next.payments.find((x) => x.id === paymentId);
      if (!rec || rec.status !== 'pending') return { ok: false };
      rec.status = PAYMENT_STATUS[status] ? status : 'expired';
      commit(next, { type: 'payment', id: rec.orderId });
      return { ok: true };
    }

    function recordPaymentIssue(issue) {
      const i = issue || {};
      const next = clone(state);
      log(next, 'error-handler', 'error', i.text || `בעיה בהודעת תשלום: ${i.reason}`, i.orderId || null);
      commit(next, { type: 'automation' });
      return { ok: true };
    }

    /* תוצאת תשלום מהספק (הודעה מאומתת או בדיקה ישירה). אותם כללים כמו ב-WF13:
       כפילות לפי txId, סכום באגורות ו-ILS בלבד, "שולמה" רק מ"התקבלה", ותשלום שני על הזמנה ששולמה נדחה ונפתחת משימה */
    function applyPaymentResult(input) {
      const n = input || {};
      if (state.processedTx[n.txId]) return { ok: true, status: 'duplicate', orderId: n.orderId, previous: state.processedTx[n.txId] };
      const next = clone(state);
      const at = now().toISOString();
      const order = next.orders.find((o) => o.id === n.orderId);
      const rec = next.payments.find((p) => p.providerRef === n.providerRef);
      const reject = (reason, textValue, task) => {
        next.processedTx[n.txId] = `rejected:${reason}`;
        log(next, 'error-handler', 'error', textValue, n.orderId || null);
        if (task) addTaskTo(next, { ...task, priority: 'high', role: task.role || 'manager', related: order ? { type: 'order', id: order.id } : null });
        commit(next, { type: 'payment', id: n.orderId });
        return { ok: false, status: 'rejected', reason, orderId: n.orderId };
      };
      if (!order) return reject('order_not_found', `הודעת תשלום להזמנה שלא קיימת (${n.orderId}). לא בוצע שינוי`);
      if (!rec || rec.orderId !== order.id) return reject('unknown_payment', `הודעת תשלום עם מזהה עסקה לא מוכר להזמנה ${order.id}. לא בוצע שינוי`);
      rec.txId = n.txId;
      if (n.currency !== 'ILS' || !sameAmount(n.amount, order.total) || !sameAmount(rec.amount, order.total)) {
        rec.status = n.status === 'success' ? 'needs_refund' : rec.status;
        return reject('amount_mismatch', `סכום בהודעת התשלום (${n.amount} ${n.currency}) לא תואם להזמנה ${order.id} (${order.total} ILS). ההזמנה לא סומנה כשולמה`,
          { title: `לבדוק ידנית את התשלום בהזמנה ${order.id}: הסכום לא תואם` });
      }
      if (n.status !== 'success') {
        rec.status = n.status === 'declined' ? 'failed' : 'cancelled';
        rec.confirmedAt = at;
        next.processedTx[n.txId] = rec.status;
        order.payment.lastResult = { status: rec.status, at };
        if (order.status === 'received') order.timeline.push({ at, status: 'received', by: 'system', title: n.status === 'declined' ? 'התשלום נדחה בדף הסליקה' : 'התשלום בוטל בדף הסליקה' });
        log(next, 'payment', 'warning', `${n.status === 'declined' ? 'תשלום נדחה' : 'תשלום בוטל'} בהזמנה ${order.id}. ההזמנה ממתינה לתשלום`, order.id);
        commit(next, { type: 'payment', id: order.id });
        return { ok: true, status: n.status, orderId: order.id };
      }
      if (order.payment.status === 'paid') {
        rec.status = 'needs_refund';
        return reject('double_payment', `תשלום שני להזמנה ${order.id} שכבר שולמה (${n.txId}). לא הופק מסמך נוסף`,
          { title: `תשלום כפול בהזמנה ${order.id}: להחזיר את העסקה ${n.txId} דרך ספק הסליקה` });
      }
      if (order.status !== 'received') {
        rec.status = 'needs_refund';
        return reject('order_not_payable', `תשלום הגיע להזמנה ${order.id} במצב "${ORDER_STATUS[order.status].short}". ההזמנה לא שונתה`,
          { title: `תשלום להזמנה ${order.id} שכבר ${ORDER_STATUS[order.status].short}: לבדוק ולהחזיר דרך ספק הסליקה` });
      }
      rec.status = 'paid';
      rec.confirmedAt = at;
      rec.confirmedBy = n.source === 'status-check' ? 'status-check' : 'provider';
      rec.installments = n.installments || rec.installments;
      next.processedTx[n.txId] = 'paid';
      order.payment.installments = rec.installments;
      order.payment.lastResult = { status: 'paid', at };
      const doc = markPaid(next, order, at, 'system', { txId: n.txId, providerRef: n.providerRef, note: n.source === 'status-check' ? 'אושר בבדיקה ישירה מול ספק הסליקה' : '' });
      log(next, 'payment', 'ok', `תשלום אושר בהזמנה ${order.id} (${n.txId})${n.source === 'status-check' ? ' בבדיקה ישירה מול הספק' : ''}`, order.id);
      commit(next, { type: 'payment', id: order.id });
      return { ok: true, status: 'paid', orderId: order.id, document: clone(doc) };
    }

    /* העברה בנקאית: הצוות מאשר שההעברה נקלטה, עם אסמכתה. בהעלאה לאוויר זה עובר דרך פונקציית השרת עם בדיקת הרשאה */
    function confirmBankTransfer(id, info) {
      const i = info || {};
      const reference = text(i.reference);
      const next = clone(state);
      const order = next.orders.find((o) => o.id === id);
      if (!order) return { ok: false, error: 'ההזמנה לא נמצאה' };
      if (order.payment.method !== 'bank') return { ok: false, error: 'ההזמנה הזאת לא בהעברה בנקאית' };
      if (order.status !== 'received' || order.payment.status !== 'pending') return { ok: false, error: 'ההזמנה כבר לא ממתינה לתשלום' };
      if (!/^[\p{L}\p{N}-]{3,30}$/u.test(reference)) return { ok: false, errors: { reference: 'נא לכתוב את מספר האסמכתה מהבנק (3 עד 30 תווים)' } };
      const at = now().toISOString();
      const n = next.payments.filter((p) => p.orderId === id).length + 1;
      const txId = `BANK-${id}-${n}`;
      const rec = {
        id: nextId(next, 'payment', 'PAY-', 4), orderId: id, provider: 'bank', providerRef: reference, txId,
        amount: order.total, currency: 'ILS', status: 'paid', method: 'bank', installments: 1,
        idempotencyKey: `bank:${id}:${n}`, createdAt: at, confirmedAt: at, confirmedBy: `staff:${i.by || 'staff'}`,
      };
      next.payments.unshift(rec);
      next.processedTx[txId] = 'paid';
      order.payment.lastResult = { status: 'paid', at };
      const doc = markPaid(next, order, at, i.by || 'staff', { txId, providerRef: reference, note: text(i.note) || `העברה בנקאית, אסמכתה ${reference}` });
      log(next, 'payment', 'ok', `העברה בנקאית אושרה בהזמנה ${id} (אסמכתה ${reference})`, id);
      commit(next, { type: 'payment', id });
      return { ok: true, order: read.order(id), document: clone(doc) };
    }

    function openTicket(input) {
      const payload = input || {};
      const errors = {};
      if (!TICKET_TYPES[payload.type]) errors.type = 'נא לבחור נושא';
      if (text(payload.text).length < 5) errors.text = 'נא לכתוב כמה מילים על הבקשה';
      const next = clone(state);
      const customer = next.customers.find((c) => c.id === payload.customerId);
      if (!customer) errors.customerId = 'צריך להתחבר לאזור האישי';
      const order = payload.orderId ? next.orders.find((o) => o.id === payload.orderId && o.customerId === payload.customerId) : null;
      if (payload.orderId && !order) errors.orderId = 'ההזמנה לא נמצאה בחשבון שלך';
      if (payload.type === 'return' && order) {
        const win = read.returnWindow(order);
        if (!win.eligible) errors.type = win.reason === 'expired' ? 'עברו 14 יום מהמסירה. אפשר לפתוח קריאת אחריות במקום' : 'אפשר לבקש החזרה רק אחרי שההזמנה נמסרה';
      }
      if (Object.keys(errors).length) return { ok: false, errors };
      const id = nextId(next, 'ticket', 'T-', 4);
      const at = now().toISOString();
      const ticket = {
        id,
        customerId: customer.id,
        orderId: order ? order.id : null,
        type: payload.type,
        status: 'open',
        createdAt: at,
        subject: text(payload.subject) || TICKET_TYPES[payload.type],
        messages: [{ from: 'customer', at, text: text(payload.text) }],
      };
      next.tickets.unshift(ticket);
      if (payload.type === 'return' && order) {
        order.status = 'return_requested';
        order.timeline.push({ at, status: 'return_requested', by: 'customer', note: text(payload.text) });
        addTaskTo(next, { title: `לטפל בבקשת החזרה ${id} (הזמנה ${order.id})`, role: 'ops', related: { type: 'ticket', id } });
      } else {
        addTaskTo(next, { title: `לענות לפנייה ${id}: ${ticket.subject}`, role: 'sales', related: { type: 'ticket', id } });
      }
      log(next, 'support-agent', 'ok', `פנייה ${id} נקלטה וסווגה: ${TICKET_TYPES[payload.type]}`, id);
      commit(next, { type: 'ticket', id });
      return { ok: true, ticket: clone(ticket) };
    }

    function replyTicket(id, reply) {
      const payload = reply || {};
      const body = text(payload.text);
      if (body.length < 2) return { ok: false, errors: { text: 'ההודעה ריקה' } };
      const next = clone(state);
      const ticket = next.tickets.find((t) => t.id === id);
      if (!ticket) return { ok: false, error: 'הפנייה לא נמצאה' };
      if (payload.from === 'customer' && payload.customerId !== ticket.customerId) return { ok: false, error: 'אין הרשאה לפנייה הזאת' };
      ticket.messages.push({ from: payload.from === 'customer' ? 'customer' : 'staff', at: now().toISOString(), text: body });
      if (payload.from === 'customer' && ticket.status === 'waiting') ticket.status = 'open';
      if (payload.from !== 'customer' && payload.status && TICKET_STATUS[payload.status]) ticket.status = payload.status;
      commit(next, { type: 'ticket', id });
      return { ok: true, ticket: clone(ticket) };
    }

    /* ---------- צ'אט חי: שיחה מהצ'אט באתר שעוברת לנציג אנושי ----------
       הלקוח לוחץ "נציג אנושי" בצ'אט ← נפתחת שיחה (C-0201) עם התמליל עד עכשיו, ומשימה לצוות המכירות והשירות.
       הנציג עונה ממסך "פניות שירות" ב-CRM, והתשובה מופיעה ללקוח בחלון הצ'אט (אותו דפדפן: localStorage + אירוע storage).
       לא צריך חשבון באתר. שם ומייל לא חובה. במצב הדגמה זו סימולציה: אין שליחה החוצה */
    const CHAT_FROM = new Set(['customer', 'bot', 'staff', 'system']);
    function chatsOf(next) { if (!Array.isArray(next.chats)) next.chats = []; if (!next.counters.chat) next.counters.chat = 200; return next.chats; }
    function openChat(input) {
      const p = input || {};
      const sessionId = text(p.sessionId).slice(0, 120);
      if (!/^[A-Za-z0-9:._-]{4,120}$/u.test(sessionId)) return { ok: false, error: 'השיחה לא מזוהה' };
      const next = clone(state);
      const chats = chatsOf(next);
      const open = chats.find((c) => c.sessionId === sessionId && c.status !== 'closed');
      if (open) return { ok: true, chat: clone(open), existing: true };
      const email = text(p.email).toLowerCase();
      if (email && !validEmail(email)) return { ok: false, errors: { email: 'כתובת המייל לא תקינה' } };
      const at = now().toISOString();
      const id = nextId(next, 'chat', 'C-', 4);
      const transcript = (Array.isArray(p.transcript) ? p.transcript : [])
        .filter((m) => m && CHAT_FROM.has(m.from) && text(m.text))
        .slice(-12)
        .map((m) => ({ from: m.from, at, text: text(m.text).slice(0, 1000) }));
      const customer = p.customerId ? next.customers.find((c) => c.id === p.customerId) : null;
      const chat = {
        id, sessionId, status: 'waiting', createdAt: at,
        name: text(p.name).slice(0, 60) || (customer ? customer.name : ''),
        email: email || (customer ? customer.email : ''),
        customerId: customer ? customer.id : null,
        reason: text(p.reason).slice(0, 120) || 'הלקוח ביקש נציג אנושי',
        messages: transcript.concat([{ from: 'system', at, text: 'השיחה הועברה לנציג אנושי' }]),
      };
      chats.unshift(chat);
      next.chats = chats.slice(0, 100);
      addTaskTo(next, { title: `לענות בצ'אט ${id}${chat.name ? ` (${chat.name})` : ''}`, role: 'sales', priority: 'high', related: { type: 'chat', id } });
      log(next, 'support-agent', 'warning', `שיחת צ'אט ${id} הועברה לנציג אנושי: ${chat.reason}`, id);
      commit(next, { type: 'chat', id });
      return { ok: true, chat: clone(chat) };
    }
    function chatSay(id, input) {
      const p = input || {};
      const body = text(p.text).slice(0, 1000);
      if (body.length < 1) return { ok: false, errors: { text: 'ההודעה ריקה' } };
      const next = clone(state);
      const chat = chatsOf(next).find((c) => c.id === id);
      if (!chat) return { ok: false, error: 'השיחה לא נמצאה' };
      if (chat.status === 'closed') return { ok: false, error: 'השיחה הסתיימה' };
      const from = p.from === 'staff' ? 'staff' : 'customer';
      if (from === 'customer' && text(p.sessionId) !== chat.sessionId) return { ok: false, error: 'אין הרשאה לשיחה הזאת' };
      chat.messages.push({ from, at: now().toISOString(), text: body, by: from === 'staff' ? text(p.by) || 'staff' : undefined });
      if (from === 'staff') chat.status = 'active';
      commit(next, { type: 'chat', id });
      return { ok: true, chat: clone(chat) };
    }
    function closeChat(id, by) {
      const next = clone(state);
      const chat = chatsOf(next).find((c) => c.id === id);
      if (!chat) return { ok: false, error: 'השיחה לא נמצאה' };
      if (chat.status === 'closed') return { ok: true, chat: clone(chat) };
      const at = now().toISOString();
      chat.status = 'closed';
      chat.closedAt = at;
      chat.messages.push({ from: 'system', at, text: by === 'customer' ? 'הלקוח סיים את השיחה' : 'הנציג סיים את השיחה' });
      next.tasks.forEach((t) => { if (t.related && t.related.type === 'chat' && t.related.id === id && t.status !== 'done') t.status = 'done'; });
      commit(next, { type: 'chat', id });
      return { ok: true, chat: clone(chat) };
    }

    function setTicketStatus(id, status) {
      if (!TICKET_STATUS[status]) return { ok: false, error: 'סטטוס לא מוכר' };
      const next = clone(state);
      const ticket = next.tickets.find((t) => t.id === id);
      if (!ticket) return { ok: false, error: 'הפנייה לא נמצאה' };
      ticket.status = status;
      commit(next, { type: 'ticket', id });
      return { ok: true };
    }

    function addTask(task) {
      const title = text(task && task.title);
      if (title.length < 3) return { ok: false, errors: { title: 'נא לכתוב משימה' } };
      const next = clone(state);
      const created = addTaskTo(next, { ...task, title });
      commit(next, { type: 'task', id: created.id });
      return { ok: true, task: clone(created) };
    }

    function setTaskStatus(id, status) {
      if (!TASK_STATUS[status]) return { ok: false, error: 'סטטוס לא מוכר' };
      const next = clone(state);
      const task = next.tasks.find((t) => t.id === id);
      if (!task) return { ok: false, error: 'המשימה לא נמצאה' };
      task.status = status;
      commit(next, { type: 'task', id });
      return { ok: true };
    }

    function updateCustomer(id, patch) {
      const p = patch || {};
      const next = clone(state);
      const c = next.customers.find((x) => x.id === id);
      if (!c) return { ok: false, error: 'הלקוח לא נמצא' };
      const errors = {};
      if (p.phone !== undefined) { const ph = normPhone(p.phone); if (!ph) errors.phone = 'טלפון לא תקין'; else c.phone = ph; }
      if (p.city !== undefined) { if (text(p.city).length < 2) errors.city = 'נא לכתוב עיר'; else c.city = text(p.city); }
      if (p.marketing !== undefined) { c.marketing = !!p.marketing; c.marketingAt = now().toISOString(); }
      if (Object.keys(errors).length) return { ok: false, errors };
      commit(next, { type: 'customer', id });
      return { ok: true, customer: clone(c) };
    }

    /* לקוח חדש שנפתח ידנית במערכת הצוות. נשמר בדפדפן בלבד: בשרת אין פעולה ליצירת לקוח,
       ושם כרטיס לקוח נפתח עם ההזמנה הראשונה. אותם כללים כמו בקופה: מייל ייחודי, טלפון ישראלי, עיר */
    function addCustomer(input) {
      const p = input || {};
      const errors = {};
      const name = text(p.name).replace(/\s+/gu, ' ');
      const email = normEmail(p.email);
      const phone = normPhone(p.phone);
      const company = text(p.company).replace(/\s+/gu, ' ');
      const city = text(p.city).replace(/\s+/gu, ' ');
      if (name.length < 2 || name.length > 80) errors.name = 'נא לכתוב שם מלא (2 עד 80 תווים)';
      if (!validEmail(email) || email.length > 120) errors.email = 'נא לכתוב מייל תקין, למשל name@domain.co.il';
      if (!phone) errors.phone = 'נא לכתוב טלפון ישראלי, למשל 050-1234567';
      if (company.length > 80) errors.company = 'שם החברה ארוך מדי (עד 80 תווים)';
      if (city.length < 2 || city.length > 60) errors.city = 'נא לכתוב עיר';
      if (Object.keys(errors).length) return { ok: false, errors };
      const existing = state.customers.find((c) => normEmail(c.email) === email);
      if (existing) return { ok: false, errors: { email: 'כבר יש לקוח עם המייל הזה' }, existing: clone(existing) };
      const next = clone(state);
      const at = now().toISOString();
      const customer = {
        id: nextId(next, 'customer', 'CUST-', 4),
        name,
        email,
        phone,
        type: company ? 'B2B' : 'B2C',
        company: company || undefined,
        city,
        since: at,
        marketing: !!p.marketing,
        marketingAt: p.marketing ? at : null,
      };
      next.customers.push(customer);
      commit(next, { type: 'customer', id: customer.id });
      return { ok: true, customer: clone(customer) };
    }

    function setStock(sku, stock, by) {
      return moveStock(sku, { reason: 'count', qty: stock, by });
    }

    /* תנועת מלאי ידנית. reason מתוך STOCK_REASONS (רק manual). qty: כמות חיובית, ובספירה: המלאי שנספר בפועל.
       יציאה לא יכולה להיות גדולה מהמלאי. הערה עד 200 תווים, וחובה ב"הוצאה אחרת" */
    function moveStock(sku, input) {
      const q = input || {};
      const r = STOCK_REASONS[q.reason];
      if (!r || !r.manual) return { ok: false, errors: { reason: 'נא לבחור סוג תנועה' } };
      const blank = q.qty === '' || q.qty === null || q.qty === undefined;
      const n = blank ? NaN : Number(q.qty);
      const note = text(q.note).slice(0, 200);
      const errors = {};
      if (!Number.isInteger(n) || n < (r.sign === 0 ? 0 : 1) || n > 9999) errors.qty = r.sign === 0 ? 'המלאי שנספר: מספר שלם בין 0 ל-9999' : 'כמות: מספר שלם בין 1 ל-9999';
      if (r.noteRequired && note.length < 2) errors.note = 'בהוצאה אחרת צריך לכתוב למה';
      const next = clone(state);
      const p = next.products.find((x) => x.sku === sku);
      if (!p) return { ok: false, errors: { sku: 'המוצר לא נמצא' } };
      if (!errors.qty && r.sign < 0 && n > p.stock) errors.qty = `אין מספיק במלאי: יש ${p.stock}`;
      if (Object.keys(errors).length) return { ok: false, errors };
      const before = p.stock;
      p.stock = r.sign === 0 ? n : before + r.sign * n;
      if (r.sign === 0 && p.stock === before) return { ok: true, unchanged: true, stock: before };
      const move = addMoveTo(next, { sku, reason: q.reason, delta: p.stock - before, before, after: p.stock, note, by: text(q.by) || 'staff' });
      commit(next, { type: 'product', id: sku });
      return { ok: true, move: clone(move), stock: p.stock };
    }

    /* ---------- ייצוא וייבוא (תיקונים ידניים) ----------
       הייצוא לא כולל טביעות סיסמה ובקשות כניסה. הייבוא מחליף את כל הנתונים בדפדפן הזה, אחרי בדיקה,
       ושומר קודם עותק של המצב הנוכחי ב-se-store-v1-backup, כדי שאפשר יהיה לחזור */
    function exportSnapshot() {
      const { credentials, pendingSignIn, ...rest } = clone(state);
      return { kind: BACKUP_KIND, schema: SCHEMA, dataVersion: data.version, exportedAt: now().toISOString(), state: rest };
    }

    function checkSnapshot(input) {
      const fail = (message) => ({ ok: false, error: message });
      let obj = input;
      if (typeof obj === 'string') {
        if (obj.length > IMPORT_MAX_CHARS) return fail('הקובץ גדול מדי');
        try { obj = JSON.parse(obj); } catch (error) { return fail('זה לא קובץ JSON תקין'); }
      }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return fail('מבנה הקובץ לא מוכר');
      const st = obj.kind === BACKUP_KIND ? obj.state : obj;
      if (!st || typeof st !== 'object' || Array.isArray(st)) return fail('בקובץ אין נתוני מערכת');
      if (st.schema !== SCHEMA) return fail('הקובץ ממבנה נתונים אחר');
      if (st.dataVersion !== data.version) return fail('הקובץ מגרסת נתונים אחרת של החנות. ייצאו קובץ חדש מהמערכת הנוכחית');
      const arrays = ['products', 'customers', 'orders', 'payments', 'tickets', 'tasks', 'automations'];
      const missing = arrays.filter((k) => !Array.isArray(st[k]));
      if (missing.length) return fail(`חסרות רשימות בקובץ: ${missing.join(', ')}`);
      if (!st.counters || typeof st.counters !== 'object') return fail('חסרים המונים (counters) בקובץ');
      const skus = new Set(data.products.map((x) => x.sku));
      for (const x of st.products) {
        if (!x || !skus.has(x.sku)) return fail(`מוצר לא מוכר בקובץ: ${x && x.sku ? x.sku : '?'}`);
        if (!Number.isInteger(x.stock) || x.stock < 0 || x.stock > 9999) return fail(`מלאי לא תקין למוצר ${x.sku}`);
      }
      const ids = new Set();
      for (const o of st.orders) {
        if (!o || typeof o.id !== 'string' || !/^SE-\d+$/u.test(o.id) || ids.has(o.id)) return fail(`הזמנה לא תקינה או כפולה בקובץ: ${o && o.id ? o.id : '?'}`);
        if (!Array.isArray(o.lines) || !ORDER_STATUS[o.status] || !o.payment || typeof o.payment !== 'object') return fail(`חסרים פרטים בהזמנה ${o.id}`);
        if (o.documents !== undefined && !Array.isArray(o.documents)) return fail(`רשימת המסמכים בהזמנה ${o.id} לא תקינה`);
        ids.add(o.id);
      }
      const cust = new Set();
      for (const c of st.customers) {
        if (!c || typeof c.id !== 'string' || cust.has(c.id)) return fail(`לקוח לא תקין או כפול בקובץ: ${c && c.id ? c.id : '?'}`);
        cust.add(c.id);
      }
      const docs = st.orders.reduce((n, o) => n + (o.documents || []).length, 0);
      return { ok: true, state: st, summary: { products: st.products.length, customers: st.customers.length, orders: st.orders.length, documents: docs, tasks: st.tasks.length, stockMoves: Array.isArray(st.stockMoves) ? st.stockMoves.length : 0 } };
    }

    function backupCurrent() {
      try { storage.setItem(`${KEY}-backup`, JSON.stringify(state)); return true; } catch (error) { return false; }
    }

    function importSnapshot(input) {
      const checked = checkSnapshot(input);
      if (!checked.ok) return checked;
      if (!backupCurrent()) return { ok: false, error: 'לא הצלחנו לשמור גיבוי של המצב הנוכחי, ולכן לא ייבאנו. בדקו שיש מקום פנוי בדפדפן' };
      const next = clone(checked.state);
      // סיסמאות לא מגיעות מקובץ: נשארות מהמצב הנוכחי
      next.credentials = clone(state.credentials || {});
      next.pendingSignIn = null;
      if (!next.requests || typeof next.requests !== 'object') next.requests = {};
      if (!Array.isArray(next.chats)) next.chats = [];
      if (!Array.isArray(next.stockMoves)) next.stockMoves = [];
      if (!next.processedTx || typeof next.processedTx !== 'object') next.processedTx = {};
      commit(next, { type: 'import' });
      return { ok: true, summary: checked.summary };
    }

    function backupInfo() {
      try {
        const raw = storage.getItem(`${KEY}-backup`);
        if (!raw) return null;
        const checked = checkSnapshot(raw);
        return checked.ok ? { ok: true, summary: checked.summary } : { ok: false, error: checked.error };
      } catch (error) { return null; }
    }

    function restoreBackup() {
      let raw = null;
      try { raw = storage.getItem(`${KEY}-backup`); } catch (error) { raw = null; }
      if (!raw) return { ok: false, error: 'אין גיבוי שמור בדפדפן הזה' };
      const checked = checkSnapshot(raw);
      if (!checked.ok) return { ok: false, error: `הגיבוי לא תקין: ${checked.error}` };
      const current = JSON.stringify(state);
      const next = clone(checked.state);
      next.credentials = clone(next.credentials || state.credentials || {});
      if (!Array.isArray(next.stockMoves)) next.stockMoves = [];
      commit(next, { type: 'import' });
      // אחרי השחזור, הגיבוי הוא המצב שהיה לפני השחזור. כך אפשר לבטל גם את השחזור
      try { storage.setItem(`${KEY}-backup`, current); } catch (error) { /* */ }
      return { ok: true, summary: checked.summary };
    }

    /* תיק תמונות: display = auto (צילום כשיש, אחרת איור) או art (תמיד איור). source = מזהה מתוך media.sources */
    function setMediaChoice(sku, patch) {
      const q = patch || {};
      if (!state.products.some((x) => x.sku === sku)) return { ok: false, error: 'המוצר לא נמצא' };
      const sources = ((data.media || {}).sources || []).map((s) => s.id);
      const next = clone(state);
      const cur = { ...((next.mediaChoices || {})[sku] || {}) };
      if (q.display !== undefined) {
        if (!['auto', 'art'].includes(q.display)) return { ok: false, error: 'בחירת תצוגה לא מוכרת' };
        cur.display = q.display;
      }
      if (q.source !== undefined) {
        if (q.source && !sources.includes(q.source)) return { ok: false, error: 'מקור לא מוכר' };
        if (q.source) cur.source = q.source; else delete cur.source;
      }
      if (q.note !== undefined) {
        const note = text(q.note).slice(0, 200);
        if (note) cur.note = note; else delete cur.note;
      }
      cur.updatedAt = now().toISOString();
      next.mediaChoices = { ...(next.mediaChoices || {}), [sku]: cur };
      commit(next, { type: 'media', id: sku });
      return { ok: true, choice: clone(cur) };
    }

    function exportCustomerData(customerId) {
      const c = read.customer(customerId);
      if (!c) return null;
      return { exportedAt: now().toISOString(), customer: c, orders: read.ordersFor(customerId), tickets: read.ticketsFor(customerId) };
    }

    function reset() {
      const fresh = seed(data, now);
      commit(fresh, { type: 'reset' });
      cart.clear();
      return { ok: true };
    }

    return {
      ...read,
      refresh,
      onChange,
      cart,
      session,
      placeOrder,
      validateCheckout,
      updateOrderStatus,
      recordPaymentStart,
      closePaymentAttempt,
      recordPaymentIssue,
      applyPaymentResult,
      confirmBankTransfer,
      openTicket,
      replyTicket,
      setTicketStatus,
      chats: () => clone(Array.isArray(state.chats) ? state.chats : []),
      chat: (id) => clone((Array.isArray(state.chats) ? state.chats : []).find((c) => c.id === id) || null),
      chatBySession: (sessionId) => clone((Array.isArray(state.chats) ? state.chats : []).find((c) => c.sessionId === sessionId && c.status !== 'closed') || null),
      openChat,
      chatSay,
      closeChat,
      addTask,
      setTaskStatus,
      updateCustomer,
      addCustomer,
      setStock,
      moveStock,
      exportSnapshot,
      checkSnapshot,
      importSnapshot,
      backupInfo,
      restoreBackup,
      setMediaChoice,
      exportCustomerData,
      reset,
      log: (flow, status, value, ref) => { const next = clone(state); log(next, flow, status, value, ref); commit(next, { type: 'automation' }); },
    };
  }

  return {
    createStoreDb,
    ORDER_STATUS,
    FLOW_STEPS,
    TRANSITIONS,
    TICKET_STATUS,
    TICKET_TYPES,
    TASK_STATUS,
    STOCK_REASONS,
    PRIORITY,
    FLOWS,
    PAYMENT_STATUS,
    RETURN_DAYS,
    normPhone,
    validEmail,
    keys: { store: KEY, cart: CART_KEY, session: SESSION_KEY },
  };
});
