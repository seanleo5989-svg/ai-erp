/* Shon Electronics · כלי ממשק משותפים לחנות ולמערכת הצוות.
   בונים DOM עם createElement/textContent בלבד (ה-CSP אוסר inline, ואין innerHTML עם נתונים). */
(function (root) {
  'use strict';

  const moneyFmt = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 });
  const moneyFmt2 = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const numFmt = new Intl.NumberFormat('he-IL');

  function pad(n) { return String(n).padStart(2, '0'); }

  const UI = {
    // שקלים שלמים בלי אגורות. סכום עם אגורות (למשל אחרי ריבית תשלומים) מוצג מדויק, כדי שיתאים לחיוב
    money: (n) => { const v = Math.round((Number(n) || 0) * 100) / 100; return Number.isInteger(v) ? moneyFmt.format(v) : moneyFmt2.format(v); },
    money2: (n) => moneyFmt2.format(Number(n) || 0),
    num: (n) => numFmt.format(Number(n) || 0),

    date(iso) {
      if (!iso) return '';
      const d = new Date(iso);
      return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
    },
    dateTime(iso) {
      if (!iso) return '';
      const d = new Date(iso);
      return `${UI.date(iso)} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    },
    /* "היום", "אתמול", "לפני 3 ימים", "בעוד יומיים" */
    relDay(iso, now) {
      if (!iso) return '';
      const a = new Date(iso); a.setHours(0, 0, 0, 0);
      const b = now ? new Date(now) : new Date(); b.setHours(0, 0, 0, 0);
      const diff = Math.round((a - b) / 86400000);
      if (diff === 0) return 'היום';
      if (diff === -1) return 'אתמול';
      if (diff === 1) return 'מחר';
      if (diff === -2) return 'שלשום';
      if (diff === 2) return 'בעוד יומיים';
      return diff < 0 ? `לפני ${-diff} ימים` : `בעוד ${diff} ימים`;
    },

    /* el('a', {class:'x', href:'#', dataset:{id:1}, on:{click:fn}}, 'טקסט', child) */
    el(tag, attrs, ...children) {
      const node = document.createElement(tag);
      const a = attrs || {};
      Object.keys(a).forEach((k) => {
        const v = a[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k === 'on') Object.keys(v).forEach((ev) => node.addEventListener(ev, v[ev]));
        else if (v === true) node.setAttribute(k, '');
        else node.setAttribute(k, String(v));
      });
      children.flat().forEach((c) => {
        if (c === null || c === undefined || c === false) return;
        node.append(c instanceof Node ? c : document.createTextNode(String(c)));
      });
      return node;
    },
    clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; },

    /* אייקון מתוך ה-sprite שבעמוד: <svg><use href="#i-name"></use></svg> */
    icon(name, cls) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      if (cls) svg.setAttribute('class', cls);
      const use = document.createElementNS(ns, 'use');
      use.setAttribute('href', `#i-${name}`);
      svg.appendChild(use);
      return svg;
    },

    /* תגית מצב = צבע + צורה + מילה. kind: ok | info | warn | bad | idle */
    chip(kind, label) {
      return UI.el('span', { class: `chip chip-${kind}` }, label);
    },
    ORDER_KIND: { received: 'warn', paid: 'info', packing: 'info', shipped: 'info', delivered: 'ok', return_requested: 'warn', refunded: 'idle', cancelled: 'bad' },
    orderChip(status, labels) {
      const info = (labels || (root.StoreDb && root.StoreDb.ORDER_STATUS) || {})[status] || { short: status };
      return UI.chip(UI.ORDER_KIND[status] || 'idle', info.short);
    },

    /* פרטיות: הצגה חלקית כברירת מחדל במערכת הצוות */
    maskEmail(email) {
      const [user, domain] = String(email || '').split('@');
      if (!domain) return '•••';
      return `${user.slice(0, 2)}•••@${domain}`;
    },
    maskPhone(phone) {
      const s = String(phone || '');
      return s.length >= 4 ? `•••-•••-${s.slice(-4)}` : '•••';
    },

    /* תמונת מוצר: assets/products/<sku>.webp, ואם אין, תמונת הקטגוריה, ואם גם היא חסרה, אריח טיפוגרפי */
    productMedia(product, opts) {
      const o = opts || {};
      const fig = UI.el('div', { class: `media media-${product.category}${o.size ? ` media-${o.size}` : ''}` });
      const fallback = () => {
        UI.clear(fig);
        fig.classList.add('media-type');
        // איור קו לפי סוג המוצר (product-icons.js), ומתחתיו המותג והדגם
        const art = root.SEIcons && product.kind ? root.SEIcons.draw(product.kind) : null;
        if (art) fig.classList.add('has-art');
        if (art) fig.append(art);
        fig.append(
          UI.el('span', { class: 'media-brand', dir: 'ltr' }, product.brand),
          UI.el('span', { class: 'media-model', dir: 'ltr' }, product.model),
        );
      };
      const known = (root.SE_DATA && root.SE_DATA.images) || [];
      // בתיק התמונות אפשר לבחור "תמיד איור" למוצר, גם כשיש לו צילום
      const choice = typeof UI.mediaChoice === 'function' ? UI.mediaChoice(product.sku) : null;
      if (choice && choice.display === 'art') { fallback(); return fig; }
      const sources = [product.sku, product.category].filter((k) => known.includes(k)).map((k) => `../assets/products/${k}.webp`);
      if (!sources.length) { fallback(); return fig; }
      let i = 0;
      let note = null;
      const img = UI.el('img', { alt: o.alt === undefined ? '' : o.alt, loading: o.eager ? 'eager' : 'lazy', decoding: 'async', width: 1200, height: 900 });
      img.addEventListener('error', () => { i += 1; if (note) { note.remove(); note = null; } if (i < sources.length) img.src = sources[i]; else fallback(); });
      img.src = sources[0];
      fig.append(img);
      // תמונה שאינה צילום של המוצר עצמו (נוצרה ב-AI, או דגם דומה) מסומנת "תמונה להמחשה". בתמונה ממוזערת אין מקום לתווית
      const from = ((root.SE_DATA && root.SE_DATA.imageSource) || {})[product.sku];
      if (sources[0].includes(product.sku) && (from === 'ai' || from === 'similar') && o.size !== 'thumb') {
        // כשלתמונה אין alt (המוצר כתוב לידה), גם התווית מוסתרת מקורא מסך
        note = UI.el('span', { class: 'media-note', 'aria-hidden': o.alt ? null : 'true' }, 'תמונה להמחשה');
        fig.append(note);
      }
      return fig;
    },

    /* הודעה קצרה בתחתית המסך, עם אפשרות "ביטול" */
    toast(message, options) {
      const o = options || {};
      let host = document.getElementById('toasts');
      if (!host) {
        host = UI.el('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
        document.body.append(host);
      }
      const t = UI.el('div', { class: `toast toast-${o.kind || 'ok'}` }, UI.el('span', {}, message));
      if (o.action) {
        t.append(UI.el('button', { type: 'button', class: 'toast-act', on: { click: () => { o.action.run(); t.remove(); } } }, o.action.label));
      }
      host.append(t);
      setTimeout(() => t.remove(), o.ms || 5200);
      return t;
    },

    /* סימון המותג: אייקון + שם. נבנה זהה בחנות ובמערכת */
    brand(href, sub) {
      /* השם הנגיש נגזר מהטקסט הגלוי (SHON ELECTRONICS) ועוד תוספת מוסתרת, כדי שמשתמשי קול ימצאו את הקישור לפי מה שרואים */
      return UI.el('a', { class: 'brand', href },
        UI.el('img', { class: 'brand-mark', src: '../assets/logo-mark.svg', alt: '', width: 36, height: 36 }),
        UI.el('span', { class: 'brand-word', dir: 'ltr' },
          UI.el('span', { class: 'brand-name' }, 'SHON'), ' ',
          UI.el('span', { class: 'brand-sub' }, sub || 'ELECTRONICS')),
        UI.el('span', { class: 'sr-only' }, ', לעמוד הבית'));
    },

    /* מוגדר על ידי החנות ומערכת הצוות אחרי טעינת הנתונים: sku → בחירת התמונה מתיק התמונות */
    mediaChoice: null,

    CREDIT: 'נבנה על ידי שון ליאו בלטצ\'אנו · פרויקט סיום, ג\'ון ברייס',

    /* שדה טופס נגיש: label, עזרה, הודעת שגיאה מקושרת */
    field(cfg) {
      const id = cfg.id;
      const describe = [];
      const wrap = UI.el('div', { class: `field${cfg.wide ? ' field-wide' : ''}` });
      wrap.append(UI.el('label', { for: id }, cfg.label, cfg.optional ? UI.el('span', { class: 'opt' }, ' (לא חובה)') : null));
      let control;
      if (cfg.type === 'select') {
        control = UI.el('select', { id, name: cfg.name || id, required: !cfg.optional });
        (cfg.options || []).forEach((op) => control.append(UI.el('option', { value: op.value, selected: op.value === cfg.value }, op.label)));
      } else if (cfg.type === 'textarea') {
        control = UI.el('textarea', { id, name: cfg.name || id, rows: cfg.rows || 4, required: !cfg.optional, maxlength: cfg.maxlength || 1000 });
        if (cfg.value) control.value = cfg.value;
      } else {
        control = UI.el('input', {
          id, name: cfg.name || id, type: cfg.type || 'text', required: !cfg.optional,
          autocomplete: cfg.autocomplete || 'off', inputmode: cfg.inputmode, dir: cfg.dir, value: cfg.value, maxlength: cfg.maxlength || 120,
          placeholder: cfg.placeholder,
        });
      }
      if (cfg.help) { const hid = `${id}-help`; describe.push(hid); wrap.append(control, UI.el('p', { class: 'help', id: hid }, cfg.help)); }
      else wrap.append(control);
      const eid = `${id}-err`;
      describe.push(eid);
      wrap.append(UI.el('p', { class: 'err', id: eid }));
      control.setAttribute('aria-describedby', describe.join(' '));
      return wrap;
    },
    /* שדה סיסמה: כמו field, עם כפתור "הצגה" שמחליף בין נקודות לטקסט.
       השם הנגיש מתחיל במילה הגלויה ("הצגה של הסיסמה"), כדי שמשתמשי פקודות קול יוכלו לומר את מה שהם רואים (WCAG 2.5.3) */
    passwordField(cfg) {
      const wrap = UI.field({ ...cfg, type: 'password', dir: 'ltr', maxlength: 128 });
      const input = wrap.querySelector('input');
      const word = UI.el('span', {}, 'הצגה');
      const toggle = UI.el('button', { type: 'button', class: 'pw-toggle', 'aria-controls': cfg.id }, word, UI.el('span', { class: 'sr-only' }, ` של ה${cfg.label}`));
      toggle.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        word.textContent = show ? 'הסתרה' : 'הצגה';
        input.focus();
      });
      const row = UI.el('div', { class: 'pw-row' });
      input.replaceWith(row);
      row.append(input, toggle);
      return wrap;
    },
    /* מציג שגיאות מתוך {field: 'הודעה'}, ומעביר פוקוס לשדה הראשון עם שגיאה */
    showErrors(form, errors, map) {
      let first = null;
      form.querySelectorAll('.field').forEach((f) => { f.classList.remove('has-err'); const e = f.querySelector('.err'); if (e) e.textContent = ''; const c = f.querySelector('input,select,textarea'); if (c) c.removeAttribute('aria-invalid'); });
      Object.keys(errors || {}).forEach((key) => {
        const id = (map && map[key]) || key;
        const control = form.querySelector(`#${CSS.escape(id)}`);
        const err = form.querySelector(`#${CSS.escape(id)}-err`);
        if (err) err.textContent = errors[key];
        if (control) { control.setAttribute('aria-invalid', 'true'); control.closest('.field')?.classList.add('has-err'); if (!first) first = control; }
      });
      if (first) first.focus();
      return !!first;
    },
  };

  root.SEUI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
