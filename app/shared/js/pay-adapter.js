/* Shon Electronics · מתאם התשלום: שלוש פעולות קבועות מול כל ספק סליקה.
     createPayment(orderId)      פותח דף תשלום אצל הספק. הסכום נלקח מההזמנה השמורה, לא מהדפדפן.
     verifyNotification(request) מאמת הודעת שרת מהספק: חתימה, טריות, מבנה, ורק אז מעדכן את ההזמנה.
     getStatus(providerRef)      שואל את הספק ישירות. reconcile(orderId) משתמש בזה כשהודעה לא הגיעה.
   היום יש ספק אחד: provider-sim. ספק אמיתי = קובץ provider-<שם> עם אותן פעולות, ובחירה בהגדרה.
   בסביבה המקומית החלק של "השרת" רץ בדפדפן, עם מפתח שנוצר אקראית ונשמר בדפדפן.
   בהעלאה לאוויר: verifyNotification רץ בפונקציית Vercel, המפתח במשתני סביבה, והעדכון עובר דרך WF13. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./pay-core.js'));
  else root.PayAdapter = factory(root.PayCore);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PayCore) {
  'use strict';

  const FRESH_MS = 5 * 60 * 1000;
  const STATUSES = ['success', 'declined', 'cancelled'];

  function validBody(b) {
    return b && b.type === 'payment.result'
      && typeof b.providerRef === 'string' && b.providerRef.length > 3
      && typeof b.txId === 'string' && b.txId.length > 3
      && typeof b.orderId === 'string' && b.orderId.length > 2
      && typeof b.amount === 'number' && Number.isFinite(b.amount)
      && typeof b.currency === 'string'
      && STATUSES.includes(b.status)
      && typeof b.occurredAt === 'string' && !Number.isNaN(Date.parse(b.occurredAt));
  }

  function createPaymentAdapter(options) {
    const o = options || {};
    const db = o.db;
    const provider = o.provider;
    const webhookSecret = o.webhookSecret;
    const now = o.now || (() => new Date());
    if (!db || !provider || !webhookSecret) throw new Error('מתאם התשלום צריך db, provider ו-webhookSecret');

    async function createPayment(orderId, opts) {
      const order = db.order(orderId);
      if (!order) return { ok: false, error: 'not_found', message: 'ההזמנה לא נמצאה' };
      if (order.payment.method === 'bank') return { ok: false, error: 'bank', message: 'בהעברה בנקאית אין דף תשלום. הצוות מאשר את ההעברה כשהיא נקלטת' };
      if (!provider.methods.includes(order.payment.method)) return { ok: false, error: 'bad_method', message: 'אמצעי התשלום לא נתמך אצל ספק הסליקה' };
      if (order.status !== 'received' || order.payment.status !== 'pending') return { ok: false, error: 'not_payable', message: 'ההזמנה כבר לא ממתינה לתשלום' };
      // מספר התשלומים נלקח רק מההזמנה השמורה, כמו הסכום. בקשה מהדפדפן לא משנה אותו
      const wanted = order.payment.installments || 1;
      const installments = order.payment.method === 'card' ? Math.min(provider.maxInstallments, Math.max(1, Math.floor(Number(wanted) || 1))) : 1;

      // ניסיון פתוח שעוד בתוקף: אותו מפתח נגד כפילות, אותו דף. כך לחיצה כפולה לא פותחת שני תשלומים
      const open = db.paymentsFor(orderId).find((p) => p.provider === provider.id && p.status === 'pending');
      if (open) {
        const again = await provider.createSession({ orderId, amount: order.total, currency: 'ILS', method: order.payment.method, installments: open.installments, idempotencyKey: open.idempotencyKey, returnUrl: `store/index.html#/thanks/${orderId}` });
        if (again.ok) return { ok: true, repeated: true, pageUrl: again.pageUrl, providerRef: again.providerRef, paymentId: open.id };
        if (again.status === 'success') {
          // הספק כבר גבה, וההודעה לא הגיעה אלינו: מעדכנים לפי הספק במקום לפתוח תשלום שני
          const settled = await reconcile(orderId);
          return { ok: false, error: 'already_paid', status: settled.status, message: 'התשלום כבר התקבל אצל ספק הסליקה. ההזמנה עודכנה' };
        }
        db.closePaymentAttempt(open.id, { declined: 'failed', cancelled: 'cancelled' }[again.status] || 'expired');
      }
      const attempt = db.paymentsFor(orderId).length + 1;
      const idempotencyKey = `pay:${orderId}:${attempt}`;
      const res = await provider.createSession({ orderId, amount: order.total, currency: 'ILS', method: order.payment.method, installments, idempotencyKey, returnUrl: `store/index.html#/thanks/${orderId}` });
      if (!res.ok) return { ok: false, error: res.error, message: 'לא הצלחנו לפתוח את דף התשלום. אפשר לנסות שוב בעוד רגע' };
      const rec = db.recordPaymentStart({ orderId, provider: provider.id, providerRef: res.providerRef, idempotencyKey, amount: order.total, currency: 'ILS', method: order.payment.method, installments });
      if (!rec.ok) return { ok: false, error: rec.error, message: rec.message || 'לא הצלחנו לשמור את ניסיון התשלום' };
      return { ok: true, repeated: !!res.repeated || !!rec.repeated, pageUrl: res.pageUrl, providerRef: res.providerRef, paymentId: rec.payment.id };
    }

    /* מה שפונקציית השרת עושה עם הודעה מהספק. http: 401 חתימה, 400 מבנה, 200 לכל תוצאה עסקית */
    async function verifyNotification(request) {
      const req = request || {};
      const v = await PayCore.verifyNotification(webhookSecret, req.rawBody, req.signature);
      if (!v.ok) {
        db.recordPaymentIssue({ reason: 'bad_signature', text: 'הגיעה הודעת תשלום עם חתימה שגויה. ההזמנה לא שונתה' });
        return { ok: false, http: 401, status: 'rejected', reason: 'bad_signature' };
      }
      const body = v.body;
      if (!validBody(body)) {
        db.recordPaymentIssue({ reason: 'bad_schema', text: 'הגיעה הודעת תשלום במבנה לא תקין. ההזמנה לא שונתה' });
        return { ok: false, http: 400, status: 'rejected', reason: 'bad_schema' };
      }
      if (now().getTime() - Date.parse(body.occurredAt) > FRESH_MS) {
        db.recordPaymentIssue({ reason: 'stale', orderId: body.orderId, text: `הודעת תשלום ישנה מדי להזמנה ${body.orderId}. נדחתה, ואפשר לבדוק מול הספק` });
        return { ok: false, http: 200, status: 'rejected', reason: 'stale', orderId: body.orderId };
      }
      const result = db.applyPaymentResult({ ...body, source: 'notification' });
      return { http: 200, ...result };
    }

    function getStatus(providerRef) { return provider.getStatus(providerRef); }

    /* בדיקה יזומה מול הספק: מתקנת מצב כשהודעת השרת לא הגיעה. שאילתה ישירה לספק אמינה בלי חתימה */
    async function reconcile(orderId) {
      const open = db.paymentsFor(orderId).find((p) => p.provider === provider.id && p.status === 'pending');
      if (!open) return { ok: true, status: 'nothing_pending' };
      const s = provider.getStatus(open.providerRef);
      if (!s.ok) return { ok: false, status: 'unknown', reason: s.error };
      if (s.status === 'pending') return { ok: true, status: 'pending' };
      if (s.status === 'expired') { db.closePaymentAttempt(open.id, 'expired'); return { ok: true, status: 'expired' }; }
      return db.applyPaymentResult({
        type: 'payment.result', providerRef: s.providerRef, txId: s.txId, orderId: s.orderId, amount: s.amount, currency: s.currency,
        status: s.status, method: s.method, installments: s.installments, occurredAt: s.completedAt, source: 'status-check',
      });
    }

    return { createPayment, verifyNotification, getStatus, reconcile };
  }

  return { createPaymentAdapter, FRESH_MS };
});
