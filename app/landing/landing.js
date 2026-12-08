/* Shon Electronics · דף הכניסה: פתיחת הלוגו עם ברקים.
   הסרטון מתנגן פעם אחת בכל ביקור (sessionStorage), בלי קול ובלי לולאה, ויש כפתור "דלג".
   לא מתנגן כשהתנועה כבויה (בהגדרות הנגישות או במערכת), ולא כשהקובץ לא נטען. אז נשאר הלוגו הרגיל. */
(function () {
  'use strict';

  var SRC = 'assets/intro/logo-intro.mp4';
  var KEY = 'se-intro-v1';
  var box = document.querySelector('[data-intro]');
  if (!box) return;

  function motionOk() {
    var m = document.documentElement.getAttribute('data-motion');
    if (m === 'on') return true;
    if (m === 'off') return false;
    return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function seen() {
    try { return sessionStorage.getItem(KEY) === '1'; } catch (e) { return false; }
  }
  function markSeen() {
    try { sessionStorage.setItem(KEY, '1'); } catch (e) { /* בלי אחסון: יתנגן שוב בביקור הבא */ }
  }

  if (!motionOk() || seen()) return;

  var video = document.createElement('video');
  video.className = 'gate-video';
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.setAttribute('aria-hidden', 'true');
  video.preload = 'auto';
  video.src = SRC;

  var skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'gate-skip';
  skip.textContent = 'דלג על הפתיחה';

  var finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    markSeen();
    box.classList.add('is-done');
    box.classList.remove('is-playing');
    var hadFocus = document.activeElement === skip;
    if (skip.parentNode) skip.parentNode.removeChild(skip);
    // הפוקוס עובר לכפתורי הכניסה, כדי שמי שעובד במקלדת לא יאבד את המקום
    if (hadFocus) { var doors = document.getElementById('doors'); if (doors) doors.focus(); }
    setTimeout(function () { if (video.parentNode) video.parentNode.removeChild(video); }, 700);
  }
  function fail() {
    if (finished) return;
    finished = true;
    box.classList.remove('is-playing');
    if (video.parentNode) video.parentNode.removeChild(video);
    if (skip.parentNode) skip.parentNode.removeChild(skip);
  }

  video.addEventListener('ended', finish);
  video.addEventListener('error', fail);
  skip.addEventListener('click', function () { video.pause(); finish(); });
  // משתמש שמכבה תנועה באמצע: עוצרים מיד
  new MutationObserver(function () { if (!motionOk()) { video.pause(); finish(); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });

  // כפתור "דלג" מופיע רק כשהסרטון באמת מתנגן. עד אז רואים את הלוגו הרגיל
  function started() {
    if (finished) return;
    box.classList.add('is-playing');
    if (!skip.parentNode) box.appendChild(skip);
  }
  box.appendChild(video);
  var p = video.play();
  if (p && typeof p.then === 'function') {
    p.then(started, fail);
  } else {
    started();
  }
  // אם הסרטון לא התחיל תוך 6 שניות (רשת איטית, או הקובץ עוד לא בשרת הקרוב), מוותרים עליו
  setTimeout(function () { if (!finished && video.currentTime === 0) fail(); }, 6000);
}());

/* קרוסלת המוצרים מאחורי הלוגו: משכפלים את הפס פעם אחת כדי שהלולאה תהיה רציפה, ורק אז מפעילים תנועה.
   בלי JavaScript, או כשהתנועה כבויה, נשאר פס סטטי. כפתור העצירה מופיע רק כשיש תנועה */
(function () {
  'use strict';

  var reel = document.querySelector('[data-reel]');
  var btn = document.querySelector('[data-reel-pause]');
  if (!reel) return;
  var track = reel.querySelector('.gate-reel-track');
  if (!track) return;

  function motionOk() {
    var m = document.documentElement.getAttribute('data-motion');
    if (m === 'on') return true;
    if (m === 'off') return false;
    return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  var items = Array.prototype.slice.call(track.children);
  items.forEach(function (img) { track.appendChild(img.cloneNode(true)); });

  function sync() {
    var on = motionOk();
    reel.classList.toggle('is-running', on);
    if (btn) btn.hidden = !on;
  }
  if (btn) {
    btn.addEventListener('click', function () {
      var paused = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      reel.classList.toggle('is-paused', paused);
    });
  }
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.addEventListener) mq.addEventListener('change', sync);
  }
  sync();
}());
