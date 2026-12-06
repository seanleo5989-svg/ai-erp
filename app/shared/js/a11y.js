/* AI-ERP · פאנל נגישות: גודל טקסט, ערכת צבעים, ניגודיות גבוהה, עצירת תנועה, הדגשת קישורים, גופן קריא.
   ההעדפות נשמרות רק בדפדפן הזה (localStorage), בלי שליחה לשום מקום.
   ההחלה המוקדמת (לפני הציור) נעשית ב-A11yPrefs.apply() מתוך תגית סקריפט קטנה ב-<head>. */
(function () {
  'use strict';

  var KEY = 'aierp-a11y-v1';
  // בהיר הוא ברירת המחדל מ-05.12. ערכה נשמרת רק אם המשתמש בחר בה בעצמו (themeChosen),
  // ולכן מי שנשאר עם 'dark' השמור מברירת המחדל הישנה עובר לבהיר, ומי שבחר כהה נשאר בכהה.
  var DEFAULTS = { text: 0, theme: 'light', themeChosen: false, contrast: 'off', motion: 'auto', links: 'off', readable: 'off' };
  var TEXT_STEPS = ['100%', '112%', '125%', '150%', '175%'];

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '{}');
      var out = {};
      for (var k in DEFAULTS) out[k] = raw[k] !== undefined ? raw[k] : DEFAULTS[k];
      out.text = Math.max(0, Math.min(TEXT_STEPS.length - 1, Number(out.text) || 0));
      if (out.themeChosen !== true) { out.themeChosen = false; out.theme = DEFAULTS.theme; }
      return out;
    } catch (_e) { return Object.assign({}, DEFAULTS); }
  }

  function save(p) {
    try { localStorage.setItem(KEY, JSON.stringify(p)); return true; } catch (_e) { return false; }
  }

  function apply(p) {
    var r = document.documentElement;
    if (p.text) r.setAttribute('data-text', String(p.text)); else r.removeAttribute('data-text');
    r.setAttribute('data-theme', p.theme === 'light' ? 'light' : 'dark');
    toggleAttr(r, 'data-contrast', p.contrast === 'on' ? 'high' : null);
    toggleAttr(r, 'data-motion', p.motion === 'off' ? 'off' : null);
    toggleAttr(r, 'data-links', p.links === 'on' ? 'on' : null);
    toggleAttr(r, 'data-readable', p.readable === 'on' ? 'on' : null);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', p.theme === 'light' ? '#F6F4EF' : '#0B0C0F');
  }

  function toggleAttr(el, name, value) {
    if (value) el.setAttribute(name, value); else el.removeAttribute(name);
  }

  window.A11yPrefs = { load: load, apply: apply, save: save, KEY: KEY };
  apply(load()); // לפני הציור: הסקריפט נטען ב-<head> בלי defer, ולכן אין הבהוב של ערכה לא נכונה

  /* ---------- הפאנל עצמו ---------- */
  function init() {
    var fab = document.getElementById('a11y-fab');
    var panel = document.getElementById('a11y-panel');
    if (!fab || !panel) return;
    var live = document.getElementById('a11y-live');
    var prefs = load();

    function announce(msg) { if (live) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30); } }

    function render() {
      var out = panel.querySelector('[data-out="text"]');
      if (out) out.textContent = TEXT_STEPS[prefs.text];
      panel.querySelectorAll('[data-theme-set]').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-theme-set') === prefs.theme));
      });
      panel.querySelectorAll('[data-pref]').forEach(function (b) {
        var key = b.getAttribute('data-pref');
        var on = key === 'motion' ? prefs.motion === 'off' : prefs[key] === 'on';
        b.setAttribute('aria-pressed', String(on));
      });
      var dec = panel.querySelector('[data-act="text-dec"]');
      var inc = panel.querySelector('[data-act="text-inc"]');
      if (dec) dec.setAttribute('aria-disabled', String(prefs.text === 0));
      if (inc) inc.setAttribute('aria-disabled', String(prefs.text === TEXT_STEPS.length - 1));
      document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
        b.setAttribute('aria-label', prefs.theme === 'light' ? 'תצוגה: מעבר למצב כהה' : 'תצוגה: מעבר למצב בהיר'); // מתחיל במילה הגלויה "תצוגה" כשהיא מוצגת
        b.setAttribute('data-mode', prefs.theme);
      });
    }

    function commit(msg) {
      apply(prefs);
      var ok = save(prefs);
      render();
      announce(ok ? msg : msg + '. ההגדרה לא נשמרה בדפדפן, והיא תחזור לברירת המחדל ברענון');
    }

    function open() {
      panel.hidden = false;
      fab.setAttribute('aria-expanded', 'true');
      var first = panel.querySelector('button');
      if (first) first.focus();
      document.addEventListener('keydown', onKey);
      document.addEventListener('pointerdown', onOutside, true);
    }

    function close(returnFocus) {
      panel.hidden = true;
      fab.setAttribute('aria-expanded', 'false');
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside, true);
      if (returnFocus) fab.focus();
    }

    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(true); } }
    function onOutside(e) { if (!panel.contains(e.target) && !fab.contains(e.target)) close(false); }

    fab.addEventListener('click', function () { panel.hidden ? open() : close(true); });

    panel.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var act = b.getAttribute('data-act');
      if (act === 'close') { close(true); return; }
      if (act === 'text-inc' || act === 'text-dec') {
        var next = prefs.text + (act === 'text-inc' ? 1 : -1);
        if (next < 0 || next >= TEXT_STEPS.length) { announce(act === 'text-inc' ? 'הטקסט כבר בגודל המרבי' : 'הטקסט כבר בגודל הרגיל'); return; }
        prefs.text = next; commit('גודל טקסט ' + TEXT_STEPS[next]); return;
      }
      if (act === 'reset') { prefs = Object.assign({}, DEFAULTS); commit('כל הגדרות הנגישות אופסו'); return; }
      var theme = b.getAttribute('data-theme-set');
      if (theme) { prefs.theme = theme; prefs.themeChosen = true; commit(theme === 'light' ? 'תצוגה בהירה' : 'תצוגה כהה'); return; }
      var key = b.getAttribute('data-pref');
      if (key) {
        var label = b.getAttribute('data-label') || '';
        if (key === 'motion') { prefs.motion = prefs.motion === 'off' ? 'auto' : 'off'; commit(label + (prefs.motion === 'off' ? ' פעיל' : ' כבוי')); }
        else { prefs[key] = prefs[key] === 'on' ? 'off' : 'on'; commit(label + (prefs[key] === 'on' ? ' פעיל' : ' כבוי')); }
      }
    });

    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.addEventListener('click', function () {
        prefs.theme = prefs.theme === 'light' ? 'dark' : 'light';
        prefs.themeChosen = true;
        commit(prefs.theme === 'light' ? 'תצוגה בהירה' : 'תצוגה כהה');
      });
    });

    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
