/* Shon Electronics · ליבת התשלום: חתימות HMAC, קוד חד-פעמי עם תוקף, והשוואה בזמן קבוע.
   אותו קוד רץ בדפדפן ובשרת (Node / Vercel), ולכן הבדיקות ב-Node בודקות את מה שרץ באתר.
   אין כאן מפתחות. המפתח מגיע מבחוץ: בשרת ממשתני הסביבה, ובסביבת הבדיקה המקומית מאחסון הדפדפן.
   UMD: window.PayCore בדפדפן, require בבדיקות. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PayCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function subtle() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (!c || !c.subtle) throw new Error('crypto.subtle לא זמין. צריך דפדפן מודרני בכתובת מאובטחת או localhost');
    return c.subtle;
  }

  function toHex(buffer) {
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function randomHex(bytes) {
    const arr = new Uint8Array(bytes || 16);
    globalThis.crypto.getRandomValues(arr);
    return toHex(arr);
  }

  function randomId(prefix) {
    return `${prefix}${randomHex(6).toUpperCase()}`;
  }

  function b64urlEncode(str) {
    const bytes = enc.encode(str);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
  }

  function b64urlDecode(str) {
    if (!/^[A-Za-z0-9_-]*$/u.test(str)) throw new Error('bad base64url');
    const b64 = str.replace(/-/gu, '+').replace(/_/gu, '/') + '==='.slice((str.length + 3) % 4);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return dec.decode(bytes);
  }

  async function hmacHex(secret, message) {
    if (typeof secret !== 'string' || secret.length < 32) throw new Error('מפתח HMAC קצר מדי');
    const key = await subtle().importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return toHex(await subtle().sign('HMAC', key, enc.encode(message)));
  }

  /* השוואה בזמן קבוע: לא עוצרת בתו הראשון שונה, כדי לא לחשוף כמה תווים נכונים */
  function safeEqual(a, b) {
    const x = String(a || '');
    const y = String(b || '');
    let diff = x.length ^ y.length;
    const n = Math.max(x.length, y.length);
    for (let i = 0; i < n; i += 1) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
    return diff === 0;
  }

  /* קוד חד-פעמי לדף התשלום: נתונים + חתימה + תוקף. החד-פעמיות נאכפת אצל מי שמחזיק את רשימת הקודים שנוצלו */
  async function signToken(secret, payload) {
    const body = b64urlEncode(JSON.stringify(payload));
    return `${body}.${await hmacHex(secret, body)}`;
  }

  async function readToken(secret, token, nowMs) {
    const parts = String(token || '').split('.');
    if (parts.length !== 2 || !parts[0] || !/^[0-9a-f]{64}$/u.test(parts[1])) return { ok: false, error: 'malformed' };
    const expected = await hmacHex(secret, parts[0]);
    if (!safeEqual(expected, parts[1])) return { ok: false, error: 'bad_signature' };
    let payload;
    try { payload = JSON.parse(b64urlDecode(parts[0])); } catch (error) { return { ok: false, error: 'malformed' }; }
    if (!payload || typeof payload.exp !== 'number') return { ok: false, error: 'malformed' };
    if ((nowMs === undefined ? Date.now() : nowMs) > payload.exp) return { ok: false, error: 'expired', payload };
    return { ok: true, payload };
  }

  /* הודעת שרת חתומה: החתימה היא על הגוף הגולמי בדיוק כפי שנשלח, לא על אובייקט שפוענח מחדש */
  async function signNotification(secret, body) {
    const rawBody = JSON.stringify(body);
    return { rawBody, signature: await hmacHex(secret, rawBody) };
  }

  async function verifyNotification(secret, rawBody, signature) {
    if (typeof rawBody !== 'string' || !/^[0-9a-f]{64}$/u.test(String(signature || ''))) return { ok: false, error: 'bad_signature' };
    const expected = await hmacHex(secret, rawBody);
    if (!safeEqual(expected, signature)) return { ok: false, error: 'bad_signature' };
    try { return { ok: true, body: JSON.parse(rawBody) }; } catch (error) { return { ok: false, error: 'malformed' }; }
  }

  /* סכומים בשקלים עם אגורות: משווים באגורות שלמות כדי לא ליפול על שגיאות עיגול */
  function sameAmount(a, b) {
    return Number.isFinite(Number(a)) && Number.isFinite(Number(b)) && Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
  }

  return { hmacHex, safeEqual, signToken, readToken, signNotification, verifyNotification, sameAmount, randomHex, randomId, b64urlEncode, b64urlDecode };
});
