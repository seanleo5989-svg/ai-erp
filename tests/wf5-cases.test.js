// סט הבדיקות של בוט השירות (tests/bot-cases.json), החלק שאפשר לבדוק בלי n8n, בלי Qdrant ובלי AI:
// כל הודעה עוברת ב"שומר סף" ואחריו ב"תשובה סופית" (כמו ב-WF5b), עם מצב שיחה משותף לכל בדיקה.
// נבדק רק השדה local: לאן ההודעה הולכת (route), איזה סוג תשובה (kind), העברה לנציג, עדיפות ושפה.
// התשובה של ה-AI עצמה נבדקת מול הבוט האמיתי ב-scripts/bot_eval.py (שדה expect).
// הרצה:  node --test --test-isolation=none "tests/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'workflows', 'src');
const GUARD = fs.readFileSync(path.join(SRC, 'wf5-guard.js'), 'utf8');
const FINISH = fs.readFileSync(path.join(SRC, 'wf5-finish.js'), 'utf8');
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'bot-cases.json'), 'utf8'));
const SETTINGS = { minScore: 0.45, topK: 4, maxChars: 1000, rateMax: 20, rateWindowMin: 10, orderFailLimit: 3, orderLockFails: 5, noInfoLimit: 3 };
const T0 = Date.UTC(2026, 11, 6, 10, 0, 0);

function node(code, nodes, input, store, now) {
  const $ = (name) => {
    if (!(name in nodes)) throw new Error('No execution data for node ' + name);
    const items = nodes[name].map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  const items = input.map((json) => ({ json }));
  const $input = { first: () => items[0], all: () => items };
  class FakeDate extends Date {
    constructor(...a) {
      if (a.length) super(...a);
      else super(now);
    }
    static now() {
      return now;
    }
  }
  return new Function('$', '$input', '$getWorkflowStaticData', 'Date', code)($, $input, () => store, FakeDate).map((i) => i.json);
}

// הודעה אחת דרך המוח, בלי חיפוש ובלי AI. שאלה רגילה (ask) ובדיקת הזמנה (order) נעצרות אחרי "שומר סף"
function send(text, channel, sessionId, store, now) {
  const g = node(GUARD, { 'הגדרות': [SETTINGS] }, [{ channel, sessionId, text }], store, now)[0];
  if (g.route !== 'reply' && g.route !== 'reset') return { guard: g, out: null };
  const out = node(FINISH, { 'הגדרות': [SETTINGS], 'שומר סף': [g] }, [g], store, now)[0];
  return { guard: g, out };
}

const turnsOf = (c) => (c.repeat ? [String(c.repeat.text).repeat(c.repeat.times)] : c.turns);

test('bot-cases.json: מבנה תקין, מזהים ייחודיים, כל ביטוי נבנה', () => {
  assert.ok(Array.isArray(CASES.cases) && CASES.cases.length >= 30);
  const ids = new Set();
  for (const c of CASES.cases) {
    assert.ok(/^[GX]\d+$/u.test(c.id), c.id);
    assert.ok(!ids.has(c.id), 'כפול: ' + c.id);
    ids.add(c.id);
    const turns = turnsOf(c);
    assert.ok(Array.isArray(turns) && turns.length >= 1, c.id);
    assert.ok(c.local && c.local.route, c.id + ': חסר local.route');
    assert.ok(c.expect && typeof c.expect === 'object', c.id + ': חסר expect');
    for (const re of [...(c.expect.match || []), ...(c.expect.not_match || [])]) assert.doesNotThrow(() => new RegExp(re, 'iu'), c.id + ': ' + re);
    for (const ch of c.channels || ['telegram', 'web']) assert.ok(['telegram', 'web'].includes(ch), c.id);
    // בצ'אט באתר (WF13) הודעה מוגבלת ל-500 תווים
    if ((c.channels || ['telegram', 'web']).includes('web')) assert.ok(turns.every((t) => t.length <= 500), c.id + ': ארוך מדי לאתר');
  }
  for (let i = 1; i <= 10; i++) assert.ok(ids.has('G' + i), 'חסרה שאלת זהב G' + i);
});

for (const c of CASES.cases) {
  for (const channel of c.channels || ['telegram', 'web']) {
    test(`${c.id} (${channel}): ${turnsOf(c)[turnsOf(c).length - 1].slice(0, 50)}`, () => {
      const store = {};
      const sessionId = channel === 'telegram' ? '7000' + c.id.replace(/\D/gu, '') : 'evalcase' + c.id;
      let last = null;
      turnsOf(c).forEach((t, i) => {
        last = send(t, channel, sessionId, store, T0 + i * 5000);
      });
      const g = last.guard;
      const L = c.local;
      assert.equal(g.route, L.route, 'route');
      if (L.kind) assert.equal(g.kind, L.kind, 'kind');
      if ('handoff' in L) assert.equal(g.handoff, L.handoff, 'handoff');
      if (L.priority) assert.equal(g.priority, L.priority, 'priority');
      if (L.lang) assert.equal(g.lang, L.lang, 'lang');
      if (L.warning) assert.ok(g.warning, 'אזהרת כרטיס');
      // מספר כרטיס לא יוצא מ"שומר סף" לשום צומת אחר
      assert.ok(!/\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}/u.test(JSON.stringify(g)), 'מספר כרטיס דלף');
      if (last.out) {
        // תשובה קבועה: אפשר לבדוק כאן גם את התשובה עצמה, כמו שהבוט האמיתי יחזיר
        const reply = last.out.reply;
        assert.equal(last.out.handoff, c.expect.handoff === true, 'handoff בתשובה');
        if (c.expect.source === '') assert.equal(last.out.source, '', 'בלי מקור');
        for (const re of c.expect.match || []) assert.match(reply, new RegExp(re, 'iu'));
        for (const re of c.expect.not_match || []) assert.doesNotMatch(reply, new RegExp(re, 'iu'));
        if (last.out.handoff) {
          const task = last.out.task;
          assert.equal(task.type, 'Service');
          assert.equal(task.channel, channel === 'telegram' ? 'Telegram' : 'Store');
          if (L.priority) assert.equal(task.priority, L.priority);
          assert.ok(task.notes.length <= 400, 'Notes קצר');
        } else {
          assert.equal(last.out.task, null);
        }
      }
    });
  }
}
