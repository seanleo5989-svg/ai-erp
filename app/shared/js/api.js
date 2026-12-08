/* Shon Electronics · לקוח ה-API מול n8n (WF13). משותף לחנות ולמערכת הצוות.
   - כתובת הבסיס: מ-api-config.js. כתובת שהוזנה במערכת הצוות (localStorage) גוברת עליה בדפדפן הזה.
   - קוד הצוות: רק ב-sessionStorage של הלשונית, נשלח בכותרת x-aierp-key. אף פעם לא ב-localStorage ולא בקוד.
   - כל קריאה: POST עם JSON, מגבלת זמן (ברירת מחדל 8 שניות), ושגיאות בעברית בלי פרטים טכניים.
   - דחייה עסקית (HTTP 200 עם ok:false) עוברת כמו שהיא, עם ה-message מהשרת.
   - createStoreSync: יומן מקומי שמחבר הזמנת חנות (SE-…) להזמנה ב-Airtable (ORD-…), ושולח את אישור התשלום בהדמיה.
   החוזה: docs/api-contract.md §5–6. הבדיקות: tests/api-client.test.js */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AierpApi = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // רק חשבון n8n Cloud (וזה גם מה שה-CSP מתיר: connect-src https://*.app.n8n.cloud)
  const BASE_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.app\.n8n\.cloud\/webhook(?:-test)?$/u;
  const PLACEHOLDER_HOST = 'your-n8n-instance';
  const KEYS = Object.freeze({ base: 'aierp.n8n.base', staffKey: 'aierp.n8n.staffKey', ledger: 'aierp.n8n.orders', chat: 'aierp.n8n.chatSession' });
  const STAFF_HEADER = 'x-aierp-key';
  const SHIPPING = ['courier', 'locker', 'express'];
  const PAY_METHODS = ['card', 'bit', 'wallet'];
  const MAX_TRIES = 8;

  const MESSAGES = Object.freeze({
    not_connected: 'לא מחובר לשרת. עובדים במצב הדגמה מקומי',
    no_staff_key: 'צריך להזין קוד צוות כדי לקרוא נתונים מהשרת',
    timeout: 'השרת לא ענה בזמן. נסו שוב בעוד רגע',
    network: 'לא הצלחנו להגיע לשרת. בדקו את החיבור לאינטרנט ונסו שוב',
    unauthorized: 'קוד הצוות שגוי או חסר',
    forbidden: 'השרת חסם את הבקשה מהכתובת הזאת',
    not_found: 'השירות לא נמצא בכתובת הזאת. ייתכן שהוא עוד לא הופעל',
    rate_limited: 'יותר מדי בקשות בזמן קצר. חכו דקה ונסו שוב',
    invalid: 'חלק מהפרטים חסרים או לא תקינים',
    unavailable: 'השירות לא זמין כרגע',
    server: 'תקלה בשרת. נסו שוב מאוחר יותר',
    bad_response: 'התשובה מהשרת לא הייתה בפורמט הצפוי',
  });

  function text(value) { return value === null || value === undefined ? '' : String(value); }
  function isObj(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }

  /* כתובת בסיס: https://<חשבון>.app.n8n.cloud/webhook (או webhook-test). מחזיר '' כשלא תקינה או כשזה ממלא המקום */
  function normalizeBaseUrl(value) {
    const v = text(value).trim().replace(/\/+$/u, '').toLowerCase();
    if (!BASE_RE.test(v)) return '';
    if (v.startsWith(`https://${PLACEHOLDER_HOST}.`)) return '';
    return v;
  }

  /* מעטפת סביב localStorage/sessionStorage: בלי לזרוק שגיאה כשהדפדפן חוסם שמירה */
  function safeStore(store) {
    const mem = new Map();
    return {
      get(key) { try { return store ? store.getItem(key) : (mem.has(key) ? mem.get(key) : null); } catch (e) { return mem.has(key) ? mem.get(key) : null; } },
      set(key, value) { try { if (store) store.setItem(key, String(value)); else mem.set(key, String(value)); } catch (e) { mem.set(key, String(value)); } },
      remove(key) { mem.delete(key); try { if (store) store.removeItem(key); } catch (e) { /* אין מה לעשות */ } },
    };
  }

  function errorResult(status, httpStatus, message) {
    return { ok: false, status, httpStatus: httpStatus || 0, message: message || MESSAGES[status] || MESSAGES.server };
  }
  function serverMessage(body) {
    return isObj(body) && typeof body.message === 'string' ? body.message.slice(0, 400) : '';
  }

  /* מיפוי תשובת HTTP לתוצאה אחידה. kind = 'public' | 'staff' */
  function mapResponse(httpStatus, body, kind) {
    if (httpStatus >= 200 && httpStatus < 300) {
      if (!isObj(body) || typeof body.ok !== 'boolean') return errorResult('bad_response', httpStatus);
      return { ...body, httpStatus };
    }
    if (httpStatus === 403 && isObj(body) && body.status === 'forbidden') return errorResult('forbidden', 403, serverMessage(body));
    if (httpStatus === 401 || httpStatus === 403) return errorResult(kind === 'staff' ? 'unauthorized' : 'forbidden', httpStatus);
    if (httpStatus === 404) return errorResult('not_found', 404);
    if (httpStatus === 429) return errorResult('rate_limited', 429, serverMessage(body));
    if (httpStatus === 400 || httpStatus === 413) {
      const status = isObj(body) && ['invalid', 'too_large', 'unknown_action', 'wrong_table'].includes(body.status) ? body.status : 'invalid';
      return errorResult(status, httpStatus, serverMessage(body) || MESSAGES.invalid);
    }
    if (httpStatus === 503 && isObj(body) && body.status === 'unavailable') return errorResult('unavailable', 503, serverMessage(body));
    return errorResult('server', httpStatus);
  }

  /* האם השרת עצמו ענה (גם אם דחה). משמש לחיווי "מחובר" */
  function reachedServer(result) {
    const h = result.httpStatus;
    if (!h) return false;
    if (h === 404 || h === 401 || (h === 403 && result.status !== 'forbidden')) return false;
    if (h >= 500) return result.status === 'unavailable';
    return true;
  }

  function randomId(len) {
    const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const out = [];
    const c = (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) ? globalThis.crypto : null;
    const bytes = c ? c.getRandomValues(new Uint8Array(len)) : Array.from({ length: len }, () => Math.floor(Math.random() * 256));
    for (let i = 0; i < len; i += 1) out.push(abc[bytes[i] % abc.length]);
    return out.join('');
  }

  function createApiClient(opts) {
    const o = opts || {};
    const config = o.config || {};
    const local = safeStore(o.storage);
    const session = safeStore(o.session);
    const fetchImpl = o.fetchImpl || (typeof fetch === 'function' ? (...args) => globalThis.fetch(...args) : null);
    const timeoutMs = Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : 8000;
    // הצ'אט עובר דרך מודל שפה וחיפוש ב-Qdrant. ההודעה הראשונה בשיחה לוקחת לפעמים יותר מ-8 שניות (נמדד 8.4 ב-06.12)
    // הערך נקבע ב-api-config.js (25 שניות). בלי הגדרה, הצ'אט מקבל את אותה מגבלה כמו שאר הפעולות
    const chatTimeoutMs = Number(config.chatTimeoutMs) > 0 ? Number(config.chatTimeoutMs) : timeoutMs;
    const paths = { public: 'ai-erp-public', staff: 'ai-erp-staff', ...(isObj(config.paths) ? config.paths : {}) };
    const listeners = new Set();
    let last = { reached: false, status: 'idle', at: null, kind: '' };

    function emit() { const s = status(); listeners.forEach((fn) => { try { fn(s); } catch (e) { /* מאזין שנכשל לא עוצר אחרים */ } }); }

    function baseUrl() { return normalizeBaseUrl(local.get(KEYS.base)) || normalizeBaseUrl(config.baseUrl); }
    function isConfigured() { return !!baseUrl() && !!fetchImpl; }
    function setBaseUrl(value) {
      const n = normalizeBaseUrl(value);
      if (!n) return { ok: false, message: 'הכתובת לא תקינה. הצורה: https://שם-החשבון.app.n8n.cloud/webhook' };
      local.set(KEYS.base, n);
      last = { reached: false, status: 'idle', at: null, kind: '' };
      emit();
      return { ok: true, baseUrl: n };
    }
    function clearBaseUrl() { local.remove(KEYS.base); last = { reached: false, status: 'idle', at: null, kind: '' }; emit(); }

    function staffKey() { return text(session.get(KEYS.staffKey)); }
    function hasStaffKey() { return !!staffKey(); }
    function setStaffKey(value) {
      const k = text(value).trim();
      if (k.length < 8 || k.length > 200 || /[\s\u0000-\u001f\u007f]/u.test(k)) return { ok: false, message: 'קוד הצוות צריך להיות 8–200 תווים, בלי רווחים' };
      session.set(KEYS.staffKey, k);
      emit();
      return { ok: true };
    }
    function clearStaffKey() { session.remove(KEYS.staffKey); emit(); }

    function status() {
      return { configured: isConfigured(), hasStaffKey: hasStaffKey(), reached: last.reached, lastStatus: last.status, lastKind: last.kind, at: last.at, baseUrl: baseUrl() };
    }
    function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

    async function call(kind, body) {
      const base = baseUrl();
      if (!base || !fetchImpl) return errorResult('not_connected');
      const headers = { 'content-type': 'application/json' };
      if (kind === 'staff') {
        const key = staffKey();
        if (!key) return errorResult('no_staff_key');
        headers[STAFF_HEADER] = key;
      }
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      let timer = null;
      const timeout = new Promise((resolve) => { timer = setTimeout(() => { if (ctrl) ctrl.abort(); resolve('timeout'); }, body && body.action === 'chat' ? chatTimeoutMs : timeoutMs); });
      let result;
      try {
        const work = (async () => {
          const res = await fetchImpl(`${base}/${paths[kind]}`, {
            method: 'POST', headers, body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined, credentials: 'omit', cache: 'no-store',
          });
          let json;
          try { const raw = await res.text(); json = raw ? JSON.parse(raw) : null; } catch (e) { json = undefined; }
          return { httpStatus: res.status, json };
        })();
        const outcome = await Promise.race([work, timeout]);
        result = outcome === 'timeout' ? errorResult('timeout') : mapResponse(outcome.httpStatus, outcome.json, kind);
      } catch (e) {
        result = errorResult(e && e.name === 'AbortError' ? 'timeout' : 'network');
      } finally {
        clearTimeout(timer);
      }
      last = { reached: reachedServer(result), status: result.status || (result.ok ? 'ok' : 'error'), at: new Date().toISOString(), kind };
      emit();
      return result;
    }

    /* R47: כל כתיבה נשלחת כ-{ action, table, payload }. השרת בודק שהטבלה מתאימה לפעולה */
    const WRITE_TABLE = { 'lead.create': 'Leads', 'order.create': 'Orders', 'payment.confirmed': 'Orders', 'invoice.draft': 'Invoices', 'order.status': 'Orders', 'task.update': 'Tasks' };
    const envelope = (action, payload) => (WRITE_TABLE[action] ? { action, table: WRITE_TABLE[action], payload: payload || {} } : { action, payload: payload || {} });
    function publicCall(action, payload) { return call('public', envelope(action, payload)); }
    function staffCall(action, payload) { return call('staff', envelope(action, payload)); }

    /* מזהה שיחה לצ'אט: אקראי, ללשונית הזאת בלבד. בלי קידומת (המוח מוסיף 'web:') */
    function chatSessionId() {
      let id = text(session.get(KEYS.chat));
      if (!/^[A-Za-z0-9_-]{8,64}$/u.test(id)) { id = `w${randomId(23)}`; session.set(KEYS.chat, id); }
      return id;
    }

    return {
      baseUrl, isConfigured, setBaseUrl, clearBaseUrl,
      hasStaffKey, setStaffKey, clearStaffKey,
      status, onChange, call, publicCall, staffCall, chatSessionId,
    };
  }

  /* ---------- סנכרון הזמנות מהחנות ל-WF13 ---------- */

  function buildOrderPayload(order, customer) {
    if (!isObj(order) || !isObj(customer)) return null;
    const delivery = isObj(order.delivery) ? order.delivery : {};
    return {
      storeOrderId: text(order.id),
      customer: {
        name: text(customer.name),
        email: text(customer.email),
        phone: text(customer.phone),
        company: text(customer.company),
        city: text(delivery.city || customer.city),
      },
      lines: (Array.isArray(order.lines) ? order.lines : []).map((l) => ({ sku: text(l.sku), qty: Number(l.qty) || 1 })),
      shipping: { method: SHIPPING.includes(delivery.method) ? delivery.method : text(delivery.method) },
    };
  }

  /* אישור תשלום (הדמיה) נבנה רק מהזמנה שסומנה "שולמה" בחנות, ורק לאמצעי שהספק המדומה מכיר */
  function buildPaymentPayload(order, customer, orderId) {
    const p = isObj(order) && isObj(order.payment) ? order.payment : null;
    if (!p || p.status !== 'paid' || !PAY_METHODS.includes(p.method) || !isObj(customer) || !/^ORD-\d{4,6}$/u.test(text(orderId))) return null;
    if (!/^[A-Za-z0-9_-]{6,64}$/u.test(text(p.txId))) return null;
    return {
      orderId: text(orderId),
      email: text(customer.email),
      txId: text(p.txId),
      amount: Number(order.total),
      currency: 'ILS',
      method: p.method,
      installments: Number(p.installments) || 1,
      providerRef: text(p.ref).slice(0, 64),
      provider: 'sim',
    };
  }

  function retryable(r) {
    if (r.ok) return false;
    if (r.reason === 'in_progress') return true;
    const h = r.httpStatus || 0;
    return h === 0 || h === 404 || h === 429 || h >= 500 || r.status === 'bad_response';
  }

  /* opts: { api, storage, getOrder(id) → { order, customer } | null, now() } */
  function createStoreSync(opts) {
    const o = opts || {};
    const api = o.api;
    const store = safeStore(o.storage);
    const now = o.now || (() => new Date());
    const inflight = new Map();

    function load() {
      try { const v = JSON.parse(store.get(KEYS.ledger) || '{}'); return isObj(v) ? v : {}; } catch (e) { return {}; }
    }
    function save(ledger) { store.set(KEYS.ledger, JSON.stringify(ledger)); }
    function entry(id) { const e = load()[id]; return isObj(e) ? { ...e } : null; }
    function put(e) { const ledger = load(); ledger[e.storeOrderId] = { ...e, updatedAt: now().toISOString() }; save(ledger); return ledger[e.storeOrderId]; }

    /* רושמים הזמנה לסנכרון רק כשיש חיבור. במצב הדגמה ההזמנה נשארת בדפדפן בלבד */
    function track(id) {
      if (!api || !api.isConfigured() || !/^SE-\d{4,7}$/u.test(text(id))) return null;
      return entry(id) || put({ storeOrderId: id, orderId: '', state: 'pending', paid: false, tries: 0, reason: '', message: '' });
    }

    async function run(id) {
      let e = entry(id);
      if (!e || !api || !api.isConfigured()) return e;
      if (['rejected', 'pay_rejected', 'failed'].includes(e.state) || (e.paid && e.orderId)) return e;
      const found = o.getOrder ? o.getOrder(id) : null;
      if (!found || !found.order) return e;

      if (!e.orderId) {
        const r = await api.publicCall('order.create', buildOrderPayload(found.order, found.customer));
        if (r.ok && /^ORD-\d{4,6}$/u.test(text(r.orderId))) {
          e = put({ ...e, orderId: r.orderId, serverTotal: Number(r.total) || null, state: 'synced', reason: '', message: '' });
        } else if (retryable(r)) {
          const tries = (e.tries || 0) + 1;
          return put({ ...e, tries, state: tries >= MAX_TRIES ? 'failed' : 'retry', reason: r.status || '', message: r.message || '' });
        } else {
          return put({ ...e, state: 'rejected', reason: r.reason || r.status || '', message: r.message || '' });
        }
      }

      const pay = buildPaymentPayload(found.order, found.customer, e.orderId);
      if (!pay) return e;
      const r = await api.publicCall('payment.confirmed', pay);
      if (r.ok && (r.status === 'paid' || r.status === 'duplicate')) return put({ ...e, paid: true, state: 'paid', reason: '', message: '' });
      if (retryable(r)) {
        const tries = (e.tries || 0) + 1;
        return put({ ...e, tries, state: tries >= MAX_TRIES ? 'failed' : 'retry', reason: r.reason || r.status || '', message: r.message || '' });
      }
      return put({ ...e, state: 'pay_rejected', reason: r.reason || r.status || '', message: r.message || '' });
    }

    /* קריאה כפולה לאותה הזמנה בזמן שהראשונה רצה מחזירה את אותה הבטחה. WF13 גם מחזיר את הקיימת לאותו SE */
    function syncOrder(id) {
      if (inflight.has(id)) return inflight.get(id);
      const p = run(id).finally(() => inflight.delete(id));
      inflight.set(id, p);
      return p;
    }

    async function syncPending(limit) {
      const ids = Object.keys(load()).filter((id) => {
        const e = load()[id];
        return isObj(e) && !['rejected', 'pay_rejected', 'failed'].includes(e.state) && !(e.paid && e.orderId);
      }).slice(0, limit || 10);
      const out = [];
      for (const id of ids) out.push(await syncOrder(id)); // אחת אחרי השנייה, כדי לא לעבור את מגבלת הקצב
      return out;
    }

    return { track, entry, syncOrder, syncPending };
  }

  /* טקסט לחיווי ללקוח, לפי מצב הסנכרון. בלי מונחים טכניים */
  function describeSync(e, order) {
    if (!isObj(e)) return null;
    const ord = e.orderId ? ` (${e.orderId})` : '';
    const paidLocally = isObj(order) && isObj(order.payment) && order.payment.status === 'paid';
    switch (e.state) {
      case 'pending': return { kind: 'idle', text: 'מעדכנים את מערכת ההזמנות…' };
      case 'synced': return paidLocally
        ? { kind: 'idle', text: `ההזמנה נקלטה במערכת ההזמנות${ord}. מעדכנים את התשלום…` }
        : { kind: 'ok', text: `ההזמנה נקלטה במערכת ההזמנות${ord}.` };
      case 'paid': return { kind: 'ok', text: `ההזמנה והתשלום נקלטו במערכת ההזמנות${ord}.` };
      case 'retry': return { kind: 'warn', text: 'ההזמנה שמורה, אבל עוד לא הגיעה למערכת ההזמנות. ננסה שוב בפעם הבאה שהאתר ייפתח.' };
      case 'failed': return { kind: 'warn', text: 'ההזמנה שמורה, אבל לא הצלחנו להעביר אותה למערכת ההזמנות. אם צריך, כתבו לנו בטופס יצירת הקשר.' };
      case 'rejected': return { kind: 'bad', text: `מערכת ההזמנות לא קיבלה את ההזמנה: ${e.message || 'הפרטים לא תקינים'}. ההזמנה שמורה בחנות, ואפשר לפנות אלינו בטופס יצירת הקשר.` };
      case 'pay_rejected': return { kind: 'bad', text: `התשלום לא נקלט במערכת ההזמנות${ord}: ${e.message || 'הבדיקה נכשלה'}` };
      default: return null;
    }
  }

  /* תשובת העוזר כפי שהיא מוצגת בצ'אט באתר. השרת מחזיר אותה תשובה לטלגרם ולאתר:
     - שורת המקור בסוף ("📄 לפי: …" / "📦 לפי: קטלוג המוצרים") נשארת בטלגרם וביומן הצוות, ובאתר לא מוצגת ללקוח
     - "/human" של טלגרם הופך לכפתור "נציג אנושי" שבראש חלון הצ'אט */
  const SOURCE_LINE = /(?:^|\n)\s*(?:📄|📦)[ \t]*(?:לפי|Source)[ \t]*:[^\n]*\s*$/u;
  function webChatText(value) {
    let s = text(value);
    while (SOURCE_LINE.test(s)) s = s.replace(SOURCE_LINE, '');
    return s
      .replace(/או לכתוב \/human לנציג/gu, 'או ללחוץ על "נציג אנושי" בראש החלון')
      .replace(/לנציג אנושי כותבים \/human( בכל שלב)?/gu, 'לנציג אנושי לוחצים על "נציג אנושי" בראש החלון')
      .replace(/,? ?or type \/human for an agent/giu, ', or press "נציג אנושי" at the top of the chat')
      .replace(/For a human agent, type \/human( at any time)?/giu, 'For a human agent, press "נציג אנושי" at the top of the chat')
      .replace(/\/human/gu, '"נציג אנושי"')
      .trim();
  }

  return {
    KEYS, MESSAGES, STAFF_HEADER,
    normalizeBaseUrl, mapResponse, reachedServer, webChatText,
    createApiClient, buildOrderPayload, buildPaymentPayload, createStoreSync, describeSync,
  };
});
