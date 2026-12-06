/* Shon Electronics · ספק הסליקה של סביבת הבדיקה (provider-sim).
   מתנהג כמו ספק ישראלי אמיתי: יוצר דף תשלום עם קוד חד-פעמי חתום ובעל תוקף, מקבל תוצאה מהלקוח,
   ושולח לשרת של החנות הודעה חתומה. ניתן גם לשאול אותו "מה המצב של עסקה X?" (getStatus).
   אין כאן שדות כרטיס ואין שמירה של פרטי כרטיס. ספק אמיתי בעתיד = קובץ provider-<שם> עם אותן פעולות.
   האחסון של הספק נפרד מהאחסון של החנות (se-paysim-v1), כמו שתי מערכות נפרדות. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./pay-core.js'));
  else root.PaySimProvider = factory(root.PayCore);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PayCore) {
  'use strict';

  const KEY = 'se-paysim-v1';
  const KEYS_KEY = 'se-paysim-keys';
  const TTL_MS = 30 * 60 * 1000;
  const METHODS = ['card', 'bit', 'wallet'];
  const OUTCOMES = ['success', 'declined', 'cancelled'];
  const MAX_INSTALLMENTS = 36;

  /* מפתחות סביבת הבדיקה: נוצרים אקראית בפעם הראשונה ונשמרים בדפדפן. בשרת אמיתי הם במשתני סביבה */
  function loadSimKeys(storage) {
    try {
      const saved = JSON.parse(storage.getItem(KEYS_KEY) || 'null');
      if (saved && typeof saved.tokenKey === 'string' && saved.tokenKey.length >= 64 && typeof saved.webhookSecret === 'string' && saved.webhookSecret.length >= 64) return saved;
    } catch (error) { /* יוצרים חדשים */ }
    const fresh = { tokenKey: PayCore.randomHex(32), webhookSecret: PayCore.randomHex(32) };
    try { storage.setItem(KEYS_KEY, JSON.stringify(fresh)); } catch (error) { /* זיכרון בלבד */ }
    return fresh;
  }

  function createSimProvider(options) {
    const o = options || {};
    const storage = o.storage;
    const now = o.now || (() => new Date());
    const keys = o.keys || loadSimKeys(storage);
    const pagePath = o.pagePath || '../pay/index.html';

    function read() {
      try {
        const s = JSON.parse(storage.getItem(KEY) || 'null');
        if (s && s.sessions && s.byKey) return s;
      } catch (error) { /* מתחילים מחדש */ }
      return { sessions: {}, byKey: {} };
    }
    function write(s) { storage.setItem(KEY, JSON.stringify(s)); }
    function expired(session) { return session.status === 'pending' && now().getTime() > session.expiresAt; }
    function summary(session) {
      return {
        providerRef: session.providerRef, orderId: session.orderId, amount: session.amount, currency: session.currency,
        method: session.method, installments: session.installments, returnUrl: session.returnUrl, merchant: session.merchant,
        status: expired(session) ? 'expired' : session.status, expiresAt: session.expiresAt,
      };
    }

    async function createSession(req) {
      const r = req || {};
      if (!r.orderId || !r.idempotencyKey) return { ok: false, error: 'missing_fields' };
      if (!(Number(r.amount) > 0)) return { ok: false, error: 'bad_amount' };
      if (r.currency !== 'ILS') return { ok: false, error: 'bad_currency' };
      if (!METHODS.includes(r.method)) return { ok: false, error: 'bad_method' };
      const installments = r.method === 'card' ? Math.min(MAX_INSTALLMENTS, Math.max(1, Math.floor(Number(r.installments) || 1))) : 1;
      const s = read();
      const existingRef = s.byKey[r.idempotencyKey];
      if (existingRef && s.sessions[existingRef]) {
        const ex = s.sessions[existingRef];
        // אותו מפתח נגד כפילות = אותה בקשה. אם היא עדיין פתוחה, מחזירים את אותו דף ואותו קוד
        if (ex.status === 'pending' && !expired(ex)) return { ok: true, repeated: true, providerRef: ex.providerRef, token: ex.token, pageUrl: `${pagePath}#t=${ex.token}`, expiresAt: ex.expiresAt };
        return { ok: false, error: 'idempotency_key_used', status: summary(ex).status };
      }
      const providerRef = PayCore.randomId('SIM-');
      const expiresAt = now().getTime() + TTL_MS;
      const token = await PayCore.signToken(keys.tokenKey, { ref: providerRef, exp: expiresAt, n: PayCore.randomHex(8) });
      const after = read(); // ייתכן שבקשה מקבילה כבר נרשמה בזמן החתימה
      if (after.byKey[r.idempotencyKey]) return createSession(r);
      after.sessions[providerRef] = {
        providerRef, orderId: r.orderId, amount: Number(r.amount), currency: 'ILS', method: r.method, installments,
        idempotencyKey: r.idempotencyKey, returnUrl: r.returnUrl || '', merchant: r.merchant || 'Shon Electronics',
        status: 'pending', createdAt: now().toISOString(), expiresAt, token, txId: null, completedAt: null,
      };
      after.byKey[r.idempotencyKey] = providerRef;
      write(after);
      return { ok: true, repeated: false, providerRef, token, pageUrl: `${pagePath}#t=${token}`, expiresAt };
    }

    /* דף התשלום פותח את הקוד: חתימה, תוקף, ושלא נוצל כבר */
    async function openSession(token) {
      const t = await PayCore.readToken(keys.tokenKey, token, now().getTime());
      if (!t.ok && t.error !== 'expired') return { ok: false, error: t.error };
      const s = read();
      const session = s.sessions[(t.payload || {}).ref];
      if (!session) return { ok: false, error: 'unknown' };
      if (session.token !== token) return { ok: false, error: 'bad_signature' };
      if (!t.ok || expired(session)) return { ok: false, error: 'expired', session: summary(session) };
      if (session.status !== 'pending') return { ok: false, error: 'used', session: summary(session) };
      return { ok: true, session: summary(session) };
    }

    /* הלקוח סיים בדף התשלום. מחזיר את הודעת השרת החתומה שהספק שולח לחנות */
    async function complete(token, outcome) {
      if (!OUTCOMES.includes(outcome)) return { ok: false, error: 'bad_outcome' };
      const opened = await openSession(token);
      if (!opened.ok) return opened;
      const s = read();
      const session = s.sessions[opened.session.providerRef];
      if (session.status !== 'pending') return { ok: false, error: 'used', session: summary(session) };
      session.status = outcome;
      session.txId = PayCore.randomId('TX-');
      session.completedAt = now().toISOString();
      write(s);
      const notification = await PayCore.signNotification(keys.webhookSecret, {
        type: 'payment.result',
        providerRef: session.providerRef,
        txId: session.txId,
        orderId: session.orderId,
        amount: session.amount,
        currency: session.currency,
        status: outcome,
        method: session.method,
        installments: session.installments,
        occurredAt: session.completedAt,
      });
      return { ok: true, session: summary(session), notification };
    }

    /* שאילתה ישירה לספק. משמשת כשהודעת השרת לא הגיעה */
    function getStatus(providerRef) {
      const session = read().sessions[providerRef];
      if (!session) return { ok: false, error: 'unknown' };
      return {
        ok: true, providerRef, orderId: session.orderId, status: expired(session) ? 'expired' : session.status,
        txId: session.txId, amount: session.amount, currency: session.currency, method: session.method,
        installments: session.installments, completedAt: session.completedAt,
      };
    }

    return { id: 'sim', methods: METHODS.slice(), maxInstallments: MAX_INSTALLMENTS, createSession, openSession, complete, getStatus };
  }

  return { createSimProvider, loadSimKeys, keys: { store: KEY, keys: KEYS_KEY }, TTL_MS, METHODS, OUTCOMES, MAX_INSTALLMENTS };
});
