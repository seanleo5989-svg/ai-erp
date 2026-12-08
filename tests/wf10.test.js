// בדיקות מקומיות ל-WF10 · אישור מנהל לפניית שירות: "הכנת ההודעה למנהל" ו"בדיקת התשובה".
// הרצה:  node --test --test-isolation=none "tests/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'workflows', 'src');
const PREPARE = fs.readFileSync(path.join(SRC, 'wf10-prepare.js'), 'utf8');
const ANSWER = fs.readFileSync(path.join(SRC, 'wf10-answer.js'), 'utf8');

function run(code, nodes, input) {
  const $ = (name) => {
    if (!(name in nodes)) throw new Error('No execution data for node ' + name);
    const items = nodes[name].map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  const items = (input || []).map((json) => ({ json }));
  const $input = { first: () => items[0], all: () => items };
  return new Function('$', '$input', code)($, $input).map((i) => i.json);
}

const SETTINGS = { ownerChatId: '100200300', waitMinutes: 15 };
const NOTES = 'סיבה: בקשה לנציג\nשיחה: tg:555666777\nהלקוח כתב: המסך הגיע שבור, מה עושים?';
const IN_TG = { sessionId: 'tg:555666777', channel: 'telegram', taskRecordId: 'recAbCdEfGhIjKlMn', taskTitle: 'שירות: בקשה לנציג', taskNotes: NOTES, taskPriority: 'High', lang: 'he' };
const IN_WEB = { ...IN_TG, sessionId: 'web:abcdefgh12', channel: 'web', taskNotes: NOTES.replace('tg:555666777', 'web:abcdefgh12') };

const prepare = (input, settings = SETTINGS) => run(PREPARE, { 'פנייה שהועברה לנציג': [input], 'הגדרות': [settings] });
const check = (prep, response) => run(ANSWER, { 'הכנת ההודעה למנהל': [prep] }, [response])[0];

test('הכנה: הודעה למנהל עם הסיבה, השאלה ומספר המשימה, וטלגרם מזוהה לפי tg:', () => {
  const [p] = prepare(IN_TG);
  assert.equal(p.channel, 'telegram');
  assert.equal(p.customerChatId, '555666777');
  assert.equal(p.ownerChatId, '100200300');
  assert.equal(p.waitMinutes, 15);
  assert.match(p.message, /בוט השירות בטלגרם/u);
  assert.match(p.message, /המסך הגיע שבור/u);
  assert.match(p.message, /recAbCdEfGhIjKlMn/u);
  assert.match(p.message, /15 דקות/u);
  assert.equal(p.taskPriority, 'High');
});

test('הכנה: מייל, טלפון ומספר ארוך מוסתרים, ו-HTML עובר escape', () => {
  const notes = 'סיבה: תלונה\nהלקוח כתב: <b>דחוף</b> המייל שלי noa@example.com טלפון 050-123-4567 כרטיס 4580 1234 5678 9012';
  const [p] = prepare({ ...IN_TG, taskNotes: notes });
  assert.doesNotMatch(p.message, /noa@example\.com/u);
  assert.doesNotMatch(p.message, /050-123-4567/u);
  assert.doesNotMatch(p.message, /4580 1234/u);
  assert.match(p.message, /\(מייל הוסתר\).*\(טלפון הוסתר\).*\(מספר הוסתר\)/u);
  assert.doesNotMatch(p.message, /<b>/u);
  assert.match(p.message, /&lt;b&gt;דחוף/u);
});

test('הכנה: שיחה מהאתר. אין Chat ID ללקוח, וההודעה אומרת שהתשובה נשמרת רק במשימה', () => {
  const [p] = prepare(IN_WEB);
  assert.equal(p.channel, 'web');
  assert.equal(p.customerChatId, '');
  assert.match(p.message, /נשמרת במשימה/u);
});

test('הכנה: בלי ownerChatId הצומת נכשל עם הסבר (WF-ERR יתעד), ומשימה לא תקינה עוצרת בשקט', () => {
  assert.throws(() => prepare(IN_TG, { ownerChatId: '', waitMinutes: 15 }), /ownerChatId/u);
  assert.deepEqual(prepare({ ...IN_TG, taskRecordId: '' }), []);
  assert.deepEqual(prepare({ ...IN_TG, sessionId: 'bad session' }), []);
  assert.equal(prepare(IN_TG, { ownerChatId: '100200300', waitMinutes: 'x' })[0].waitMinutes, 15);
});

test('תשובה תקינה בטלגרם: נשלחת ללקוח, המשימה Done עם התשובה, והעדיפות נשארת', () => {
  const [p] = prepare(IN_TG);
  const r = check(p, { data: { text: '  שלום, נשלח מסך חלופי מחר. ', respondedAt: '2026-12-08T08:30:00.000Z' } });
  assert.equal(r.outcome, 'answered');
  assert.equal(r.sendToCustomer, true);
  assert.equal(r.customerChatId, '555666777');
  assert.match(r.customerText, /^תשובה מנציג של Shon Electronics:\n\nשלום, נשלח מסך חלופי מחר\.$/u);
  assert.equal(r.task.Status, 'Done');
  assert.equal(r.task.Priority, 'High');
  assert.match(r.task.Notes, /^סיבה: בקשה לנציג/u);
  assert.match(r.task.Notes, /תשובת המנהל \(08\/12\/2026 10:30\), נשלחה ללקוח בטלגרם:\nשלום, נשלח מסך חלופי מחר\./u);
});

test('תשובה ריקה: לא נשלחת. הלקוח מקבל "נציג יחזור", והמשימה Open בעדיפות High', () => {
  const [p] = prepare({ ...IN_TG, taskPriority: 'Normal' });
  const r = check(p, { data: { text: '   ' } });
  assert.equal(r.outcome, 'invalid');
  assert.match(r.reason, /ריקה/u);
  assert.match(r.customerText, /נציג יחזור אליכם בשעות הפעילות: ימים א'–ה' 09:00–18:00/u);
  assert.equal(r.task.Status, 'Open');
  assert.equal(r.task.Priority, 'High');
});

test('תשובה ארוכה מ-1,000 תווים או עם מספר כרטיס: לא נשלחת', () => {
  const [p] = prepare(IN_TG);
  const long = check(p, { data: { text: 'א'.repeat(1001) } });
  assert.equal(long.outcome, 'invalid');
  assert.doesNotMatch(long.customerText, /א{20}/u);
  const card = check(p, { data: { text: 'החיוב בוצע בכרטיס 4580-1234-5678-9012' } });
  assert.equal(card.outcome, 'invalid');
  assert.match(card.reason, /כרטיס/u);
  assert.equal(check(p, { data: { text: 'א'.repeat(1000) } }).outcome, 'answered');
});

test('timeout: בלי data.text. הלקוח בטלגרם מקבל "נציג יחזור", והמשימה Open בעדיפות High', () => {
  const [p] = prepare(IN_TG);
  for (const response of [{}, { data: {} }, { ...p }]) {
    const r = check(p, response);
    assert.equal(r.outcome, 'timeout');
    assert.equal(r.sendToCustomer, true);
    assert.match(r.customerText, /נציג יחזור אליכם/u);
    assert.equal(r.task.Status, 'Open');
    assert.equal(r.task.Priority, 'High');
    assert.match(r.task.Notes, /לא הייתה תשובה בזמן/u);
  }
});

test('שיחה מהאתר: גם תשובה תקינה לא נשלחת ללקוח, רק נשמרת במשימה', () => {
  const [p] = prepare(IN_WEB);
  const r = check(p, { data: { text: 'נחזור אליכם במייל' } });
  assert.equal(r.outcome, 'answered');
  assert.equal(r.sendToCustomer, false);
  assert.equal(r.customerText, '');
  assert.equal(r.task.Status, 'Done');
  assert.match(r.task.Notes, /לא נשלחה ללקוח \(שיחה מהאתר\)/u);
  const t = check(p, {});
  assert.equal(t.sendToCustomer, false);
  assert.equal(t.task.Status, 'Open');
});

test('אנגלית: הנוסח ללקוח באנגלית, ותשובת המנהל עוברת escape', () => {
  const [p] = prepare({ ...IN_TG, lang: 'en' });
  assert.match(check(p, {}).customerText, /An agent will get back to you/u);
  assert.match(check(p, { data: { text: 'Use <code>' } }).customerText, /^A reply from a Shon Electronics agent:\n\nUse &lt;code&gt;$/u);
});
