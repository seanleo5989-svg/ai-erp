// WF3 · בדיקת ליד חדש: נרמול, תקינות, כפילות, והאם הוא כבר לקוח.
// הקוד הזה רץ בצומת Code "בדיקת הליד" ב-WF3 (מצב Run Once for All Items).
// Why Code: נרמול טלפון ישראלי, אותם כללי תקינות כמו באפליקציה (app/js/leads-core.js),
// והצלבה עם כל הלידים והלקוחות. בצמתים מוכנים זה היה דורש הרבה IF ו-Set, ועדיין לא היה זהה לאפליקציה.
// הבדיקות המקומיות: tests/wf3-rules.test.js. הן גם בודקות שהנרמול וההודעות זהים ל-leads-core.

const STATUSES = ['New', 'Contacted', 'Replied', 'Won', 'Lost', 'Duplicate'];
const SOURCES = ['Form', 'App', 'Manual', 'Import'];

const text = (v) => (v === null || v === undefined ? '' : String(v));
const collapse = (v) => text(v).trim().replace(/\s+/gu, ' ');
const emailKey = (v) => text(v).replace(/\s+/gu, '').toLowerCase();
const len = (v) => Array.from(text(v)).length;

// זהה ל-normalizePhone ב-leads-core: מספר ישראלי תקין ← +972…, אחרת מחזירים את הקלט כמו שהוא
function normalizePhone(value) {
  const original = text(value);
  const trimmed = original.trim();
  if (!trimmed) return '';
  if (!/^\+?[\d\s().-]+$/u.test(trimmed)) return original;
  const compact = trimmed.replace(/[\s().-]/gu, '');
  let local;
  if (/^\+972\d+$/u.test(compact)) local = '0' + compact.slice(4);
  else if (/^972\d+$/u.test(compact)) local = '0' + compact.slice(3);
  else if (/^0\d+$/u.test(compact)) local = compact;
  else return original;
  const ok = /^0(?:5|7)\d{8}$/u.test(local) || /^0[23489]\d{7}$/u.test(local);
  return ok ? '+972' + local.slice(1) : original;
}
const validPhone = (p) => /^\+972(?:[57]\d{8}|[23489]\d{7})$/u.test(p);

// זהה ל-validEmail ב-leads-core
function validEmail(email) {
  if (!email || /\s/u.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || !domain || local.startsWith('.') || local.endsWith('.')) return false;
  if (local.includes('..') || domain.startsWith('.') || domain.endsWith('.')) return false;
  if (!domain.includes('.') || domain.includes('..')) return false;
  return domain.split('.').every((l) => l.length > 0 && !l.startsWith('-') && !l.endsWith('-') && /^[a-z0-9-]+$/iu.test(l));
}

// צומת Airtable (חיפוש) מחזיר { id, createdTime, fields }. alwaysOutputData מחזיר {} כשאין רשומות
const flat = (j) => (j && j.fields ? { id: j.id, createdTime: j.createdTime, ...j.fields } : j);
const rows = (name) => $(name).all().map((i) => flat(i.json)).filter((r) => r && r.id);

const leads = rows('כל הלידים').sort((a, b) => text(a.createdTime).localeCompare(text(b.createdTime)));
const customerByEmail = new Map();
for (const c of rows('כל הלקוחות')) {
  const key = emailKey(c.Email);
  if (key && !customerByEmail.has(key)) customerByEmail.set(key, c);
}
const ddmm = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');

const seen = new Map(); // לידים מאותה ריצה, כדי ששתי פניות זהות ביחד לא ייכנסו שתיהן כחדשות
const out = [];

for (const item of $('ליד נכנס').all()) {
  const raw = item.json || {};
  const errors = [];
  const notes = [];

  const lead = {
    Name: collapse(raw.Name),
    Email: emailKey(raw.Email),
    Company: collapse(raw.Company),
    Phone: normalizePhone(raw.Phone),
    Interest: text(raw.Interest).trim().replace(/\s*\n\s*/gu, ' '), // ב-Airtable זה שדה של שורה אחת
    Source: SOURCES.includes(text(raw.Source).trim()) ? text(raw.Source).trim() : 'Form',
    Status: 'New',
  };

  // אותן הודעות כמו בטופס של האפליקציה (leads-core.validateLead)
  if (!lead.Name) errors.push('השם הוא שדה חובה. כתוב שם מלא');
  else if (len(lead.Name) < 2) errors.push('השם קצר מדי. כתוב לפחות 2 תווים');
  else if (len(lead.Name) > 80) errors.push('השם ארוך מדי. כתוב עד 80 תווים');
  if (!lead.Email) errors.push('כתובת המייל היא שדה חובה. כתוב כתובת כמו name@example.com');
  else if (!validEmail(lead.Email)) errors.push('כתובת המייל לא תקינה. בדוק שיש בה @ ונקודה, למשל name@example.com');
  if (len(lead.Company) > 120) errors.push('שם החברה ארוך מדי. כתוב עד 120 תווים');
  if (len(lead.Interest) > 300) errors.push('תחום העניין ארוך מדי. כתוב עד 300 תווים');

  // טלפון לא תקין לא מפיל ליד: שומרים את הליד בלי טלפון, והקלט המקורי נשמר בהערות
  if (lead.Phone && !validPhone(lead.Phone)) {
    notes.push('טלפון שהתקבל ולא זוהה כמספר ישראלי: ' + text(raw.Phone).trim().slice(0, 40));
    lead.Phone = '';
  }

  // כפילות: הליד המקורי הוא הוותיק ביותר עם אותו מייל שאינו כפול בעצמו
  let original = null;
  if (lead.Email && !errors.length) {
    const same = leads.filter((l) => emailKey(l.Email) === lead.Email);
    original = same.find((l) => l.Status !== 'Duplicate') || same[0] || seen.get(lead.Email) || null;
    if (original) {
      lead.Status = 'Duplicate';
      lead.DuplicateOf = lead.Email;
      notes.unshift(
        'פנייה חוזרת. הליד המקורי: ' + (original.Name || lead.Email) +
        (original.createdTime ? ', נוצר ' + ddmm(original.createdTime) : '') +
        (STATUSES.includes(original.Status) ? ', מצב ' + original.Status : ''),
      );
    }
    const customer = customerByEmail.get(lead.Email);
    if (customer) {
      lead.CustomerId = customer.CustomerId;
      notes.push('כבר לקוח (' + customer.CustomerId + ')');
    }
    if (!seen.has(lead.Email)) seen.set(lead.Email, { Name: lead.Name, Status: lead.Status });
  }

  if (notes.length) lead.Notes = notes.join('\n');

  out.push({
    json: {
      valid: errors.length === 0,
      errors: errors.join('; '),
      isDuplicate: lead.Status === 'Duplicate',
      originalRecordId: original && original.id ? original.id : '',
      fields: lead,
    },
  });
}

return out;
