/* AI-ERP · שכבת תנועה עדינה לדף הנחיתה, לחנות ולמערכת הצוות.
   1. כניסה בגלילה: כותרות, כרטיסים ושורות נכנסים פעם אחת כשהם מגיעים למסך, בדירוג קטן.
   2. מעבר בין עמודים: התוכן מתבהר כשהכתובת (hash) משתנה. רענון נתונים באותו עמוד לא מזיז כלום.
   3. קפיצת הסל: המספר על הסל קופץ כשמוסיפים מוצר.
   רק opacity ו-transform. לא פועל כשמערכת ההפעלה מבקשת פחות תנועה או כשבפאנל הנגישות בחרו "עצירת אנימציות".
   בלי JavaScript, או אם משהו נכשל כאן, הכול פשוט גלוי. */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function allowed() {
    var m = root.getAttribute('data-motion');
    if (m === 'off') return false;
    if (m === 'on') return true;
    return !(reduce && reduce.matches);
  }

  // מה נכנס בגלילה. רק רכיבים שלא מקוננים זה בתוך זה, כדי ששתי תזוזות לא יתחברו
  var SEL = [
    // דף הנחיתה
    '.wrap.hero > div:first-child > *', '.section-head', '.door', '.sub-title', '.front-steps > li', '.role', '.ladder > li', '.stages > *', '.doors-status',
    // החנות
    '.hero-copy > *', '.hero-visual', '.band-head', '.grid > li', '.cat-grid > li', '.promise-title', '.promise-list > li', '.brand-row',
    '.page-head', '.pdp-media', '.pdp-info', '.pdp-more', '.ocard', '.cart-line', '.summary', '.co-sec', '.thanks-head', '.info-sec',
    // מערכת הצוות
    '.kpis > li', '.panel', '.next-group'
  ].join(',');

  var io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(function (entries) {
      var n = 0;
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var el = e.target;
        io.unobserve(el);
        el.setAttribute('data-rv', String(Math.min(n, 5))); // דירוג רק בין מי שנכנס יחד באותו רגע
        n += 1;
        el.classList.add('rv-in');
        el.addEventListener('transitionend', function done(ev) {
          if (ev.target !== el || ev.propertyName !== 'transform') return;
          el.removeEventListener('transitionend', done);
          el.classList.remove('rv', 'rv-in'); // מחזירים את הרכיב למצבו הרגיל, כדי שלא ישפיע על ריחוף או מיקום
          el.removeAttribute('data-rv');
        });
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  }

  function scan(scope) {
    if (!io || !allowed() || !scope || !scope.querySelectorAll) return;
    scope.querySelectorAll(SEL).forEach(function (el) {
      if (el.classList.contains('rv') || el.closest('[data-no-reveal], .orbit-stage, .car-track')) return;
      el.classList.add('rv');
      io.observe(el);
    });
  }

  // ---------- מעבר בין עמודים (חנות ומערכת צוות: ראוטר על hash) ----------
  function pathOf(h) { return String(h || '').split('?')[0]; }
  var lastPath = null;

  function onMainChange(main) {
    var path = pathOf(location.hash);
    if (path === lastPath) return; // רענון נתונים באותו עמוד: בלי תנועה, כדי שלא יהבהב
    lastPath = path;
    if (!allowed()) return;
    main.classList.remove('route-in');
    void main.offsetWidth; // מאתחל את האנימציה
    main.classList.add('route-in');
    scan(main);
  }

  function watchMain() {
    var main = document.getElementById('main');
    if (!main || !window.MutationObserver) return;
    new MutationObserver(function () { onMainChange(main); }).observe(main, { childList: true });
    main.addEventListener('animationend', function (e) { if (e.target === main) main.classList.remove('route-in'); });
  }

  // ---------- קפיצת הסל ----------
  function watchCart() {
    if (!window.MutationObserver) return;
    document.querySelectorAll('[data-cart-count]').forEach(function (badge) {
      var prev = Number(badge.textContent) || 0;
      new MutationObserver(function () {
        var now = Number(badge.textContent) || 0;
        if (now > prev && allowed()) {
          badge.classList.remove('bump');
          void badge.offsetWidth;
          badge.classList.add('bump');
        }
        prev = now;
      }).observe(badge, { childList: true, characterData: true, subtree: true });
      badge.addEventListener('animationend', function () { badge.classList.remove('bump'); });
    });
  }

  function init() {
    watchCart();
    var routed = document.body && (document.body.classList.contains('store') || document.getElementById('shell'));
    if (routed) watchMain();
    else requestAnimationFrame(function () { scan(document.body); }); // דף הנחיתה: אחרי שהסקריפטים שלו ציירו את התוכן
    // דף הנחיתה מצייר את "מצב המערכת" אחרי טעינה: סורקים גם את מה שנוסף שם
    var stages = document.querySelector('[data-stages]');
    if (stages && window.MutationObserver) new MutationObserver(function () { scan(stages); }).observe(stages, { childList: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
