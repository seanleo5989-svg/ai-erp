/* Shon Electronics · כניסה עם שם משתמש וסיסמה (לפרויקט ולהדגמה).
   מה זה מדגים: סיסמה לא נשמרת כטקסט, רק כ"טביעה" (PBKDF2-SHA256 עם salt אקראי לכל משתמש),
   הודעת שגיאה אחת שלא מגלה אם המשתמש קיים, ונעילה זמנית אחרי כמה ניסיונות שגויים.
   מה זה לא: אבטחה אמיתית. הבדיקה רצה בדפדפן, ולכן מי שפותח את כלי המפתחים יכול לעקוף אותה.
   במערכת אמיתית הבדיקה עוברת לשרת, עם עוגיית session מאובטחת (ראו docs/front-guide.md, "כניסה").
   UMD: window.AuthCore בדפדפן, require בבדיקות. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AuthCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ITERATIONS = 100000;
  const MIN_PASSWORD = 8;
  const MAX_ATTEMPTS = 5;
  const LOCK_MS = 60 * 1000;
  const enc = new TextEncoder();

  function subtle() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (!c || !c.subtle) throw new Error('crypto.subtle לא זמין. צריך דפדפן מודרני בכתובת מאובטחת או localhost');
    return c.subtle;
  }
  function toHex(buffer) { return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join(''); }
  function fromHex(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }
  function randomHex(bytes) {
    const arr = new Uint8Array(bytes);
    globalThis.crypto.getRandomValues(arr);
    return toHex(arr);
  }
  function safeEqual(a, b) {
    const x = String(a); const y = String(b);
    let diff = x.length ^ y.length;
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
    return diff === 0;
  }

  async function derive(password, saltHex, iterations) {
    const key = await subtle().importKey('raw', enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256);
    return toHex(bits);
  }

  /* יוצר רשומת סיסמה לשמירה: {alg, iter, salt, hash}. הסיסמה עצמה לא נשמרת בשום מקום */
  async function makeCredential(password, saltHex) {
    const salt = saltHex || randomHex(16);
    return { alg: 'pbkdf2-sha256', iter: ITERATIONS, salt, hash: await derive(password, salt, ITERATIONS) };
  }

  async function verify(password, cred) {
    if (!cred || !cred.salt || !cred.hash) return false;
    return safeEqual(await derive(password, cred.salt, cred.iter || ITERATIONS), cred.hash);
  }

  function passwordProblem(password) {
    const p = String(password || '');
    if (Array.from(p).length < MIN_PASSWORD) return `סיסמה של לפחות ${MIN_PASSWORD} תווים`;
    return null;
  }

  /* נעילה זמנית: אחרי 5 ניסיונות שגויים לאותו שם משתמש, דקה בלי ניסיונות */
  function createLimiter(storage, key, now) {
    const clock = now || (() => new Date());
    const read = () => { try { return JSON.parse(storage.getItem(key) || '{}') || {}; } catch (error) { return {}; } };
    const write = (v) => { try { storage.setItem(key, JSON.stringify(v)); } catch (error) { /* בלי אחסון: בלי נעילה */ } };
    return {
      check(id) {
        const rec = read()[id];
        const left = rec && rec.until ? rec.until - clock().getTime() : 0;
        return left > 0 ? { locked: true, retryInMs: left } : { locked: false };
      },
      fail(id) {
        const all = read();
        const rec = all[id] && !(all[id].until && all[id].until <= clock().getTime()) ? all[id] : { count: 0 };
        rec.count = (rec.count || 0) + 1;
        if (rec.count >= MAX_ATTEMPTS) { rec.until = clock().getTime() + LOCK_MS; rec.count = 0; }
        all[id] = rec;
        write(all);
      },
      reset(id) { const all = read(); delete all[id]; write(all); },
    };
  }

  return { makeCredential, verify, passwordProblem, createLimiter, safeEqual, ITERATIONS, MIN_PASSWORD, MAX_ATTEMPTS, LOCK_MS };
});
