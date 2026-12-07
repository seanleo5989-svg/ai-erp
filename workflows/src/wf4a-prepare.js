// WF4a · צומת Code "הכנת הפנייה" (Run Once for All Items).
// מקבל: ליד חדש אחד ומוצרים במלאי מ-Airtable, את תוצאות "חיפוש במוצרים" (Qdrant), ואת צומת "הגדרות".
// מחזיר: פריט אחד עם פרטי הליד, עד 3 מוצרים מתאימים, מאיפה נבחרו (productSource), הנמען והטקסט למודל.
// עוצר לפני המודל כשאין למי לשלוח, כדי שלא תהיה עלות AI על מייל שלא יישלח.
// בדיקות מקומיות: tests/wf4a.test.js
const cfg = $('הגדרות').first().json;
const flat = (r) => (r && r.fields ? Object.assign({ id: r.id }, r.fields) : r || {});
const text = (v) => (v == null ? '' : String(v));
const clip = (v, n) => {
  const s = text(v).replace(/\s+/gu, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/u;

const lead = flat($('ליד חדש אחד').first().json);
if (!lead.id) throw new Error('הכנת הפנייה: אין ליד. הצומת "יש ליד?" היה אמור לעצור קודם.');

const email = text(lead.Email).trim().toLowerCase();
if (!EMAIL.test(email)) throw new Error(`לליד ${lead.id} אין מייל תקין, ולכן לא נשלח אליו מייל.`);

const testMode = cfg.testMode !== false;
const testRecipient = text(cfg.testRecipient).trim().toLowerCase();
if (testMode && !EMAIL.test(testRecipient)) {
  throw new Error('מצב בדיקה פעיל, ובצומת "הגדרות" אין testRecipient תקין. לא נשלח מייל ולא הופעל מודל. ממלאים כתובת בדיקה שלך (לא את כתובת השולח), ומריצים שוב.');
}

// --- בחירת מוצרים לתחום העניין ---
// 1. חיפוש לפי משמעות ב-Qdrant (אוסף products, הצומת "חיפוש במוצרים"): מוצר עם ציון מעל הסף, שגם נמצא במלאי ב-Airtable.
// 2. אם Qdrant נכשל או שאין אף מוצר מעל הסף: התאמת מילים מהקטלוג (למטה).
// השם, המחיר והמלאי תמיד מ-Airtable. מ-Qdrant לוקחים רק את ה-ProductId ואת הציון.
const FINAL = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const STOP = new Set(['של', 'עם', 'על', 'את', 'או', 'גם', 'לי', 'אני', 'אנחנו', 'צריך', 'צריכה', 'צריכים', 'רוצה', 'רוצים', 'מחפש', 'מחפשת', 'מחפשים', 'משהו', 'עבור', 'בשביל', 'כמה', 'for', 'the', 'and', 'with']);
// "מסכים" ו"מסך" ← "מסכ": קודם מורידים ים/ות, ואז מחליפים אותיות סופיות
const stem = (w) => w.replace(/(ים|ות)$/u, '').replace(/[ךםןףץ]/gu, (c) => FINAL[c]);
const words = (value) => [...new Set(text(value).toLowerCase().split(/[^\p{L}\p{N}-]+/u)
  .map((w) => w.replace(/^-+|-+$/gu, ''))
  .filter((w) => w.length >= 2 && !STOP.has(w)))];
function variants(w) {
  const out = new Set([stem(w)]);
  // אותיות שימוש בתחילת מילה: "ולמשרד" ← "למשרד" ← "משרד"
  let rest = w;
  for (let i = 0; i < 2 && /^[והלבמשכ]/u.test(rest) && rest.length > 3; i++) {
    rest = rest.slice(1);
    const s = stem(rest);
    if (s.length >= 3 && !STOP.has(rest)) out.add(s);
  }
  return out;
}
const tokens = (value) => new Set(words(value).flatMap((w) => [...variants(w)]));
const hit = (set, vs) => [...vs].some((v) => set.has(v));

// כל מילה של הליד נספרת פעם אחת, לפי המקום הכי חזק שבו נמצאה: קטגוריה 3, שם 2, תיאור 1
const want = words(lead.Interest).map(variants);
const maxProducts = Math.max(1, Math.min(3, Number(cfg.maxProducts) || 3));
const catalog = $('מוצרים במלאי').all()
  .map((i) => flat(i.json))
  .filter((p) => p.ProductId && p.Name && p.InStock !== false);
const scored = catalog.map((p, order) => {
  const cat = tokens(p.Category);
  const name = tokens(p.Name);
  const desc = tokens(p.Description);
  let score = 0;
  for (const vs of want) score += hit(cat, vs) ? 3 : hit(name, vs) ? 2 : hit(desc, vs) ? 1 : 0;
  return { p, score, order };
});
const shape = (p, score) => ({
  ProductId: text(p.ProductId),
  Name: clip(p.Name, 80),
  Category: clip(p.Category, 40),
  Price: Number(p.Price) || 0,
  Description: clip(p.Description, 220),
  score,
});
const fromWords = scored
  .filter((s) => s.score > 0)
  .sort((a, b) => b.score - a.score || a.order - b.order)
  .slice(0, maxProducts)
  .map(({ p, score }) => shape(p, score));

// הסף לציון של Qdrant (0 עד 1). אפשר לשנות ב"הגדרות" (minProductScore). 0.3 הוא ערך התחלתי, לא כוונון שנמדד
const minSetting = Number(cfg.minProductScore);
const MIN_VECTOR = minSetting > 0 && minSetting < 1 ? minSetting : 0.3;
function vectorItems() {
  try { return $('חיפוש במוצרים').all() || []; } catch (e) { return []; }
}
const inStock = new Map(catalog.map((p) => [text(p.ProductId).trim().toUpperCase(), p]));
const best = new Map();
let vectorFailed = false;
if (want.length) {
  for (const it of vectorItems()) {
    const j = (it && it.json) || {};
    if (j.error) { vectorFailed = true; continue; }
    const md = (j.document && j.document.metadata) || {};
    const id = text(md.productId).trim().toUpperCase();
    const score = Number(j.score);
    const p = inStock.get(id);
    if (!p || !Number.isFinite(score) || score < MIN_VECTOR) continue;
    if (!best.has(id) || best.get(id).score < score) best.set(id, { p, score });
  }
}
const fromVector = [...best.values()]
  .sort((a, b) => b.score - a.score)
  .slice(0, maxProducts)
  .map(({ p, score }) => shape(p, Math.round(score * 1000) / 1000));
const picked = fromVector.length ? fromVector : fromWords;
const productSource = fromVector.length ? 'qdrant' : fromWords.length ? 'keywords' : 'none';

const name = clip(lead.Name, 80);
const firstName = name.split(' ')[0] || '';
const company = clip(lead.Company, 80);
const interest = clip(lead.Interest, 200);

// הטקסט למודל: נתוני הליד בתוך תגיות, כדי שהוראות שהוקלדו בטופס יישארו מידע.
// תגית שהוקלדה בטופס נמחקת, כדי שאי אפשר יהיה "לסגור" את <lead> ולכתוב מחוץ לו
const untag = (v) => text(v).replace(/<\s*\/?\s*(lead|reply|products)\b[^>]*>/giu, ' ').replace(/\s{2,}/gu, ' ').trim();
const productsForPrompt = picked.length
  ? picked.map((p) => untag(`- [${p.ProductId}] ${p.Name} (${p.Category}): ${p.Description}`)).join('\n')
  : '(לא נמצא מוצר מתאים בקטלוג)';
const promptText = [
  '<lead>',
  `שם פרטי: ${untag(firstName) || '(לא ידוע)'}`,
  `חברה: ${untag(company) || '(פרטי)'}`,
  `במה מתעניין: ${untag(interest) || '(לא כתב)'}`,
  `כבר לקוח שלנו: ${lead.CustomerId ? 'כן' : 'לא'}`,
  '</lead>',
  '<products>',
  productsForPrompt,
  '</products>',
].join('\n');

return [{
  json: {
    leadId: lead.id,
    name,
    firstName,
    email,
    company,
    interest,
    customerId: text(lead.CustomerId),
    prevNotes: text(lead.Notes).trim(),
    testMode,
    to: testMode ? testRecipient : email,
    products: picked,
    productSource,
    vectorFailed,
    promptText,
  },
}];
