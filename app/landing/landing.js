/* AI-ERP · עמוד הפרויקט: ממלא את שכבות הזכוכית ואת ספר המצב מתוך data/proof.js.
   אין כאן אף מספר שנכתב ביד: הכול מגיע מ-scripts/build_proof.py. בונים DOM עם textContent בלבד. */
(function () {
  'use strict';

  var KIND = {
    ok: { cls: 'ok', label: 'עובד' },
    partial: { cls: 'partial', label: 'נבדק חלקית' },
    planned: { cls: 'planned', label: 'מתוכנן' },
    unknown: { cls: '', label: 'לא ידוע' }
  };
  var LEAD_STATUS = { New: 'חדש', Contacted: 'נשלח מייל', Replied: 'הגיב', Won: 'נסגר', Lost: 'לא רלוונטי', Duplicate: 'כפול' };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'class') node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(function (c) { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return node;
  }

  function chip(kind, text, srStatus) {
    var k = KIND[kind] || KIND.unknown;
    var c = el('span', { class: 'chip ' + k.cls });
    if (text) { c.appendChild(el('span', { class: 'ltr', text: text })); }
    else { c.appendChild(document.createTextNode(k.label)); }
    if (srStatus) c.appendChild(el('span', { class: 'sr-only', text: ' · ' + k.label }));
    return c;
  }

  function arrow() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'arrow'); svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(ns, 'use'); use.setAttribute('href', '#i-arrow');
    svg.appendChild(use);
    return svg;
  }

  function byCode(list) { var m = {}; list.forEach(function (w) { m[w.code] = w; }); return m; }

  function render(P) {
    var wfs = P.workflows || [];
    var map = byCode(wfs);

    /* שכבת ממשק: שלושה לידים בדויים */
    var leadsBox = document.querySelector('[data-sample-leads]');
    if (leadsBox) (P.seed && P.seed.sampleLeads || []).forEach(function (l) {
      leadsBox.appendChild(el('li', null, [
        el('span', { class: 'who' }, [l.name, el('span', { text: l.company })]),
        el('span', { class: 'chip planned', text: LEAD_STATUS[l.status] || l.status })
      ]));
    });

    /* שכבת לוגיקה: שני מסלולים עם המצב האמיתי של כל workflow */
    var flowBox = document.querySelector('[data-flow]');
    if (flowBox) [['WF1', 'WF8'], ['WF3', 'WF4a', 'WF4b']].forEach(function (codes, i) {
      if (i) flowBox.appendChild(el('span', { class: 'sr-only', text: '. ' }));
      codes.forEach(function (code, j) {
        if (j) flowBox.appendChild(arrow());
        var w = map[code];
        flowBox.appendChild(chip(w ? w.kind : 'unknown', code, true));
      });
      if (i === 0) flowBox.appendChild(el('span', { class: 'break', 'aria-hidden': 'true' }));
    });

    /* שכבת נתונים: טבלאות וספירת רשומות הדוגמה */
    var tablesBox = document.querySelector('[data-tables]');
    var tables = (P.seed && P.seed.tables) || {};
    if (tablesBox) Object.keys(tables).forEach(function (name) {
      tablesBox.appendChild(el('div', null, [el('b', { text: String(tables[name]) }), el('span', { text: name })]));
    });

    /* שורת הוכחה בפתיחה */
    var tests = P.tests || [];
    var pass = 0, fail = 0;
    tests.forEach(function (t) { pass += t.pass || 0; fail += t.fail || 0; });
    var counts = { ok: 0, partial: 0, planned: 0 };
    wfs.forEach(function (w) { if (counts[w.kind] !== undefined) counts[w.kind]++; });
    var line = document.querySelector('[data-proofline]');
    if (line) {
      if (P.testsRan) {
        line.appendChild(el('span', null, [el('strong', { class: 'num', text: String(pass) }), ' בדיקות אוטומטיות עברו']));
        if (fail) line.appendChild(el('span', { class: 'chip bad', text: fail + ' נכשלו' }));
        line.appendChild(el('span', { class: 'sep', 'aria-hidden': 'true' }));
      }
      line.appendChild(el('span', null, [el('strong', { class: 'num', text: String(counts.ok) }), ' תהליכים עובדים, ',
        el('strong', { class: 'num', text: String(counts.partial) }), ' נבדקו חלקית']));
      line.appendChild(el('span', { class: 'sep', 'aria-hidden': 'true' }));
      line.appendChild(el('span', { text: 'עודכן ' + (P.generatedLabel || '') }));
      line.hidden = false;
    }

    /* ספר המצב לפי שלבים */
    var stagesBox = document.querySelector('[data-stages]');
    var order = [], groups = {};
    wfs.forEach(function (w) {
      if (!groups[w.stage]) { groups[w.stage] = []; order.push(w.stage); }
      groups[w.stage].push(w);
    });
    order.sort();
    order.forEach(function (stage) {
      var list = groups[stage];
      var ok = list.filter(function (w) { return w.kind === 'ok'; }).length;
      var title = list[0].stageTitle;
      var ul = el('ul', { class: 'wf-list' });
      list.forEach(function (w) {
        ul.appendChild(el('li', { class: 'wf' }, [
          el('span', { class: 'wf-code', text: w.code }),
          el('span', { class: 'wf-name', text: w.name }),
          el('span', { class: 'wf-detail', text: w.detail }),
          chip(w.kind)
        ]));
      });
      stagesBox.appendChild(el('section', { class: 'stage glass', 'aria-label': title }, [
        el('h3', null, [title, el('small', { text: ok + ' מתוך ' + list.length + ' עובדים' })]),
        ul
      ]));
    });

    var foot = document.querySelector('[data-ledger-foot]');
    if (foot) {
      if (P.testsRan) tests.forEach(function (t) {
        foot.appendChild(el('span', null, ['בדיקות ' + t.suite + ': ', el('b', { text: (t.pass || 0) + ' מתוך ' + ((t.pass || 0) + (t.fail || 0)) }), ' עברו']));
      });
      else foot.appendChild(el('span', { text: 'הבדיקות לא הורצו בבנייה הזו' }));
      foot.appendChild(el('span', null, [el('b', { text: String(P.decisions || 0) }), ' החלטות תכנון מתועדות']));
      foot.appendChild(el('span', { text: 'נבנה ' + (P.generatedLabel || '') }));
      foot.hidden = false;
    }
  }

  function renderMissing() {
    var box = document.querySelector('[data-stages]');
    if (!box) return;
    box.appendChild(el('div', { class: 'empty-state glass' }, [
      el('p', { text: 'לא נמצאו נתוני מצב, ולכן אין כאן מה להציג.' }),
      el('p', null, ['כדי לבנות אותם, מריצים בתיקיית הפרויקט: ', el('code', { text: 'python scripts/build_proof.py' })])
    ]));
  }

  function start() {
    if (window.AIERP_PROOF && Array.isArray(window.AIERP_PROOF.workflows)) render(window.AIERP_PROOF);
    else renderMissing();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
