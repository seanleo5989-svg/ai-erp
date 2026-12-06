// בדיקות מקומיות לכללי WF3 (קליטת ליד). מריצות את workflows/src/wf3-rules.js בלי n8n.
// הרצה:  node --test --test-isolation=none "tests/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const LeadsCore = require('../app/shared/js/leads-core.js');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'workflows', 'src', 'wf3-rules.js'), 'utf8');

const LEADS = [
  { id: 'recL1', createdTime: '2026-11-20T09:00:00.000Z', Name: 'גלעד נחום', Email: 'gilad.n@example.com', Status: 'Contacted' },
  { id: 'recL2', createdTime: '2026-11-25T09:00:00.000Z', Name: 'גלעד נחום', Email: 'gilad.n@example.com', Status: 'Duplicate' },
  { id: 'recL3', createdTime: '2026-11-26T09:00:00.000Z', Name: 'רותם שלו', Email: 'rotem.s@example.org', Status: 'New' },
];
const CUSTOMERS = [{ id: 'recC5', CustomerId: 'CUST-0005', Email: 'michal.a@example.com' }];

// כך צומת Airtable (חיפוש) מחזיר רשומה: השדות בתוך fields
const asAirtable = ({ id, createdTime, ...fields }) => ({ id, createdTime, fields });

function run(incoming, { leads = LEADS, customers = CUSTOMERS } = {}) {
  const nodes = {
    'ליד נכנס': incoming,
    'כל הלידים': leads.length ? leads.map(asAirtable) : [{}], // alwaysOutputData מחזיר פריט ריק
    'כל הלקוחות': customers.length ? customers.map(asAirtable) : [{}],
  };
  const $ = (name) => ({ all: () => (nodes[name] || []).map((json) => ({ json })) });
  return new Function('$', CODE)($).map((i) => i.json);
}

const lead = (over) => ({ Name: 'דנה ישראלי', Email: 'dana.i@example.com', Source: 'Form', ...over });

test('ליד חדש ותקין: מנורמל ונשמר כ-New', () => {
  const [r] = run([lead({ Name: '  דנה   ישראלי ', Email: ' Dana.I@Example.COM ', Phone: '050-123-4567', Company: ' ישראלי  בע"מ ' })]);
  assert.equal(r.valid, true, r.errors);
  assert.equal(r.isDuplicate, false);
  assert.deepEqual(
    { Name: r.fields.Name, Email: r.fields.Email, Phone: r.fields.Phone, Company: r.fields.Company, Status: r.fields.Status },
    { Name: 'דנה ישראלי', Email: 'dana.i@example.com', Phone: '+972501234567', Company: 'ישראלי בע"מ', Status: 'New' },
  );
  assert.equal(r.fields.Notes, undefined);
});

test('אותו מייל בכתיב אחר: כפול של הליד הוותיק שאינו כפול', () => {
  const [r] = run([lead({ Name: 'גלעד', Email: 'GILAD.N@example.com ' })]);
  assert.equal(r.valid, true);
  assert.equal(r.isDuplicate, true);
  assert.equal(r.fields.Status, 'Duplicate');
  assert.equal(r.fields.DuplicateOf, 'gilad.n@example.com');
  assert.equal(r.originalRecordId, 'recL1');
  assert.match(r.fields.Notes, /פנייה חוזרת\. הליד המקורי: גלעד נחום, נוצר 20\/11\/2026, מצב Contacted/);
});

test('כשכל הלידים עם המייל כפולים, המקורי הוא הוותיק מביניהם', () => {
  const onlyDup = [{ id: 'recX', createdTime: '2026-11-01T00:00:00.000Z', Name: 'א', Email: 'x@example.com', Status: 'Duplicate' }];
  const [r] = run([lead({ Email: 'x@example.com' })], { leads: onlyDup });
  assert.equal(r.isDuplicate, true);
  assert.equal(r.originalRecordId, 'recX');
});

test('מייל של לקוח קיים: ליד חדש עם CustomerId והערה', () => {
  const [r] = run([lead({ Email: 'Michal.A@example.com' })]);
  assert.equal(r.fields.Status, 'New');
  assert.equal(r.fields.CustomerId, 'CUST-0005');
  assert.match(r.fields.Notes, /כבר לקוח \(CUST-0005\)/);
});

test('שתי פניות עם אותו מייל באותה ריצה: השנייה כפולה', () => {
  const [a, b] = run([lead({ Email: 'same@example.com' }), lead({ Email: 'SAME@example.com' })], { leads: [] });
  assert.equal(a.isDuplicate, false);
  assert.equal(b.isDuplicate, true);
  assert.equal(b.originalRecordId, '');
  assert.match(b.fields.Notes, /הליד המקורי: דנה ישראלי/);
});

test('מייל לא תקין או חסר: הליד לא נשמר, עם אותה הודעה כמו באפליקציה', () => {
  const [bad, missing] = run([lead({ Email: 'dana@' }), lead({ Email: '' })]);
  assert.equal(bad.valid, false);
  assert.equal(bad.errors, LeadsCore.validateLead(LeadsCore.normalizeLead(lead({ Email: 'dana@' }))).errors.Email);
  assert.equal(missing.valid, false);
  assert.match(missing.errors, /שדה חובה/);
  assert.equal(bad.isDuplicate, false);
});

test('שם חסר או קצר: הליד לא נשמר', () => {
  const [none, short] = run([lead({ Name: '  ' }), lead({ Name: 'א' })]);
  assert.match(none.errors, /השם הוא שדה חובה/);
  assert.match(short.errors, /קצר מדי/);
});

test('טלפון לא תקין לא מפיל את הליד: נשמר בלי טלפון, והקלט בהערות', () => {
  const [r] = run([lead({ Phone: '12345' })]);
  assert.equal(r.valid, true);
  assert.equal(r.fields.Phone, '');
  assert.match(r.fields.Notes, /טלפון שהתקבל ולא זוהה כמספר ישראלי: 12345/);
});

test('מקור לא מוכר הופך ל-Form, מקור מוכר נשמר', () => {
  const [a, b] = run([lead({ Source: 'Spam' }), lead({ Email: 'b@example.com', Source: 'App' })], { leads: [] });
  assert.equal(a.fields.Source, 'Form');
  assert.equal(b.fields.Source, 'App');
});

test('טבלאות ריקות (פריט ריק מ-alwaysOutputData) לא מפילות את הבדיקה', () => {
  const [r] = run([lead()], { leads: [], customers: [] });
  assert.equal(r.valid, true);
  assert.equal(r.isDuplicate, false);
});

test('הנרמול זהה לאפליקציה (leads-core) בשם, מייל, חברה וטלפון', () => {
  const samples = [
    { Name: ' נועה  לוי ', Email: ' Noa.Levi@Example.com', Company: '  לוי  ושות ', Phone: '+972 50-111-2222' },
    { Name: 'Ron', Email: 'RON@EXAMPLE.NET', Company: '', Phone: '972-3-555-1234' },
    { Name: 'טל', Email: 'tal@example.co.il', Phone: '03 5551234' },
    { Name: 'שי', Email: 'shai@example.com', Phone: '(052) 777 8888' },
  ];
  const results = run(samples.map((s) => ({ ...s, Source: 'App' })), { leads: [], customers: [] });
  samples.forEach((s, i) => {
    const core = LeadsCore.normalizeLead(s);
    for (const key of ['Name', 'Email', 'Company', 'Phone']) {
      assert.equal(results[i].fields[key], core[key], `${key} של דוגמה ${i}`);
    }
  });
});

test('תחום עניין מכמה שורות נשמר בשורה אחת (שדה של שורה אחת ב-Airtable)', () => {
  const [r] = run([lead({ Interest: '  מסך גדול\r\n\nלמשרד  ' })], { leads: [] });
  assert.equal(r.fields.Interest, 'מסך גדול למשרד');
});
