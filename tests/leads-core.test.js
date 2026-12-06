const test = require('node:test');
const assert = require('node:assert/strict');

const core = require('../app/shared/js/leads-core.js');

function validLead(overrides = {}) {
  return {
    Name: 'נועה לביא',
    Email: 'noa@example.com',
    Company: '',
    Phone: '+972501234567',
    Status: 'New',
    Source: 'App',
    Interest: '',
    ...overrides,
  };
}

test('הקבועים תואמים לסכמה ולתוויות בעברית', () => {
  assert.deepEqual(core.STATUSES, ['New', 'Contacted', 'Replied', 'Won', 'Lost', 'Duplicate']);
  assert.deepEqual(core.SOURCES, ['Form', 'App', 'Manual', 'Import']);
  assert.equal(core.STATUS_LABELS_HE.Won, 'נסגר בהצלחה');
  assert.equal(core.STATUS_LABELS_HE.Duplicate, 'כפול');
});

test('נרמול מסיר רווחים כפולים, מנרמל מייל ומוסיף ברירות מחדל בלי לשנות קלט', () => {
  const input = { Name: '  נועה   לביא ', Email: ' Noa.Lavi @Example.COM ', Company: '  אופק   דיגיטלי  ' };
  const before = { ...input };
  const actual = core.normalizeLead(input);
  assert.deepEqual(input, before);
  assert.notStrictEqual(actual, input);
  assert.equal(actual.Name, 'נועה לביא');
  assert.equal(actual.Email, 'noa.lavi@example.com');
  assert.equal(actual.Company, 'אופק דיגיטלי');
  assert.equal(actual.Status, 'New');
  assert.equal(actual.Source, 'App');
});

test('תחום עניין נחתך בקצוות ושדות מטא נשמרים', () => {
  const actual = core.normalizeLead({ Interest: '  מסך   גדול  ', id: 'lead-1' });
  assert.equal(actual.Interest, 'מסך   גדול');
  assert.equal(actual.id, 'lead-1');
});

test('טלפון ריק נשאר ריק', () => {
  assert.equal(core.normalizePhone('   '), '');
  assert.equal(core.normalizePhone(null), '');
});

test('חמש צורות של טלפונים ישראליים מנורמלות', () => {
  const cases = [
    ['050-123-4567', '+972501234567'],
    ['0501234567', '+972501234567'],
    ['+972 50 123 4567', '+972501234567'],
    ['972501234567', '+972501234567'],
    ['03-1234567', '+97231234567'],
  ];
  cases.forEach(([input, expected]) => assert.equal(core.normalizePhone(input), expected));
});

test('טלפון שאינו ישראלי מוחזר כפי שהתקבל', () => {
  assert.equal(core.normalizePhone('123-45'), '123-45');
  assert.equal(core.normalizePhone(' phone '), ' phone ');
});

test('ליד מנורמל תקין עובר אימות', () => {
  assert.deepEqual(core.validateLead(validLead()), { ok: true, errors: {} });
});

test('שם חסר מקבל הודעה עברית שמסבירה מה לתקן', () => {
  const result = core.validateLead(validLead({ Name: '' }));
  assert.equal(result.ok, false);
  assert.match(result.errors.Name, /חובה.*כתוב/u);
});

test('שם קצר מדי נדחה', () => {
  assert.equal(core.validateLead(validLead({ Name: 'נ' })).errors.Name, 'השם קצר מדי. כתוב לפחות 2 תווים');
});

test('שם ארוך מ-80 תווים נדחה', () => {
  assert.match(core.validateLead(validLead({ Name: 'א'.repeat(81) })).errors.Name, /80/u);
});

test('מייל חסר נדחה', () => {
  assert.match(core.validateLead(validLead({ Email: '' })).errors.Email, /חובה/u);
});

test('ארבע צורות מייל שגויות נדחות עם דוגמה שימושית', async (t) => {
  for (const email of ['name.example.com', 'name@@example.com', '.name@example.com', 'name@example.']) {
    await t.test(email, () => {
      const message = core.validateLead(validLead({ Email: email })).errors.Email;
      assert.match(message, /name@example\.com/u);
    });
  }
});

test('חברה ארוכה מ-120 תווים נדחית', () => {
  assert.match(core.validateLead(validLead({ Company: 'ח'.repeat(121) })).errors.Company, /120/u);
});

test('טלפון לא ישראלי נדחה', () => {
  assert.match(core.validateLead(validLead({ Phone: '123-45' })).errors.Phone, /ישראלי/u);
});

test('סטטוס ומקור שאינם בסכמה נדחים', () => {
  const result = core.validateLead(validLead({ Status: 'Pending', Source: 'Unknown' }));
  assert.match(result.errors.Status, /בחר/u);
  assert.match(result.errors.Source, /בחר/u);
});

test('תחום עניין ארוך מ-300 תווים נדחה', () => {
  assert.match(core.validateLead(validLead({ Interest: 'מ'.repeat(301) })).errors.Interest, /300/u);
});

test('כפילות מייל נמצאת גם ברישיות ורווחים אחרים', () => {
  const existing = { id: 'lead-1', Email: 'Noa@Example.com' };
  assert.strictEqual(core.findDuplicate([existing], { Email: ' noa@example.COM ' }), existing);
  assert.equal(core.findDuplicate([existing], { Email: 'other@example.com' }), null);
});

test('חיפוש בעברית מתעלם מניקוד ומרווחים כפולים', () => {
  const leads = [{ Name: 'שָׁלוֹם   לוי', Email: 'shalom@example.com', Company: '', Status: 'New' }];
  assert.deepEqual(core.searchLeads(leads, { q: 'שלום לוי' }), leads);
});

test('חיפוש באנגלית אינו תלוי רישיות ומחפש גם בחברה', () => {
  const emailLead = { Name: 'א', Email: 'NOA@example.com', Company: '', Status: 'New' };
  const companyLead = { Name: 'ב', Email: 'b@example.com', Company: 'Future Labs', Status: 'Won' };
  assert.deepEqual(core.searchLeads([emailLead, companyLead], { q: 'noa@' }), [emailLead]);
  assert.deepEqual(core.searchLeads([emailLead, companyLead], { q: 'future' }), [companyLead]);
});

test('חיפוש ריק מחזיר מערך חדש וסינון סטטוס מצמצם אותו', () => {
  const leads = [
    { Name: 'א', Email: 'a@example.com', Company: '', Status: 'New' },
    { Name: 'ב', Email: 'b@example.com', Company: '', Status: 'Won' },
  ];
  const all = core.searchLeads(leads, { q: '' });
  assert.deepEqual(all, leads);
  assert.notStrictEqual(all, leads);
  assert.deepEqual(core.searchLeads(leads, { q: '', status: 'Won' }), [leads[1]]);
});

test('מיון הוא יציב ואינו משנה את מערך המקור', () => {
  const leads = [
    { id: 'first', Name: 'זהה' },
    { id: 'second', Name: 'זהה' },
    { id: 'third', Name: 'אביב' },
  ];
  const before = [...leads];
  const sorted = core.sortLeads(leads, { by: 'Name', dir: 'asc' });
  assert.deepEqual(sorted.map((lead) => lead.id), ['third', 'first', 'second']);
  assert.deepEqual(leads, before);
});

test('ברירת המחדל ממיינת Created בסדר יורד', () => {
  const older = { id: 'older', Created: '2026-01-01T00:00:00.000Z' };
  const newer = { id: 'newer', Created: '2026-02-01T00:00:00.000Z' };
  assert.deepEqual(core.sortLeads([older, newer]).map((lead) => lead.id), ['newer', 'older']);
});

test('ספירת סטטוסים כוללת גם אפסים ומתעלמת מערך לא מוכר', () => {
  assert.deepEqual(core.countByStatus([{ Status: 'New' }, { Status: 'New' }, { Status: 'Won' }, { Status: 'Other' }]), {
    New: 2,
    Contacted: 0,
    Replied: 0,
    Won: 1,
    Lost: 0,
    Duplicate: 0,
  });
});

test('נתוני ההדגמה כוללים שישה לידים בדויים, דומיין שמור וכל הסטטוסים', () => {
  const leads = core.demoLeads();
  assert.equal(leads.length, 6);
  assert.equal(new Set(leads.map((lead) => lead.Email)).size, 6);
  assert.ok(leads.every((lead) => lead.Email.endsWith('@example.com') && lead.Demo === true));
  assert.deepEqual(new Set(leads.map((lead) => lead.Status)), new Set(core.STATUSES));
});
