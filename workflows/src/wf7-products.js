// WF7 · טקסט אחד בעברית לכל מוצר, לפני ההעלאה ל-Qdrant.
// הקוד הזה רץ בצומת Code "בניית טקסט למוצרים" ב-WF7 (מצב Run Once for All Items).
// Why Code: מכל רשומת Products צריך לבנות טקסט אחד לחיפוש (שם, מותג, קטגוריה, מחיר, אחריות, מלאי, תיאור)
// ו-metadata לשורת המקור בתשובת הבוט. בצומת Set זה היה ביטוי ארוך אחד, והבדיקות שלפני העלות
// (אין מוצרים, מזהה כפול, יותר מדי מוצרים, כתובת Qdrant חסרה) צריכות לעצור את כל ההרצה, לא פריט אחד.
// הבדיקות המקומיות: tests/wf7-products.test.js.

const MAX_PRODUCTS = 100; // שומר על עלות ה-embeddings. היום יש 27 דגמים
const MAX_TEXT = 3000; // טקסט קצר מזה נשאר נקודה אחת ב-Qdrant (ה-splitter חותך רק מעל 4000)
const PRODUCT_ID = /^[A-Z0-9][A-Z0-9-]{2,30}$/u;

const settings = $('הגדרות').first().json || {};
const qdrantUrl = String(settings.qdrantUrl || '').trim().replace(/\/+$/u, '');
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/iu.test(qdrantUrl) || /paste|your-cluster/iu.test(qdrantUrl)) {
  throw new Error('חסרה כתובת Qdrant תקינה בצומת "הגדרות". מדביקים את כתובת האשכול, למשל https://xxxx.cloud.qdrant.io:6333');
}

// צומת Airtable (search) מחזיר שדות שטוחים. גם מבנה עם fields נתמך.
// Airtable לא מחזיר תיבת סימון ריקה, ולכן InStock חסר = לא במלאי.
const rows = $input
  .all()
  .map((item) => {
    const j = item.json || {};
    const f = j.fields && typeof j.fields === 'object' ? j.fields : j;
    return { recordId: String(j.id || ''), f };
  })
  .filter((r) => Object.keys(r.f).some((k) => k !== 'id' && k !== 'createdTime'));

if (!rows.length) throw new Error('אין מוצרים בטבלת Products ב-Airtable. לא מעלים כלום, והגרסה הקודמת ב-Qdrant נשארת.');
if (rows.length > MAX_PRODUCTS) {
  throw new Error('בטבלת Products יש ' + rows.length + ' מוצרים. המקסימום הוא ' + MAX_PRODUCTS + ', כדי לשמור על עלות ה-embeddings.');
}

function clean(value) {
  return String(value == null ? '' : value).replace(/\s+/gu, ' ').trim();
}

function money(n) {
  const [whole, cents] = Number(n).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/gu, ',');
  return (cents === '00' ? grouped : grouped + '.' + cents) + ' ₪';
}

// המותג הוא המילה הראשונה בשם, אם היא באנגלית (Apple, ASUS, DJI…). שם בעברית: בלי שורת מותג
function brandOf(name) {
  const m = /^([A-Za-z][A-Za-z0-9&.-]*)\s/u.exec(name);
  return m ? m[1] : '';
}

const seen = new Map();
const products = [];
for (const { recordId, f } of rows) {
  const where = recordId ? ' (רשומה ' + recordId + ')' : '';
  const productId = clean(f.ProductId).toUpperCase();
  const name = clean(f.Name);
  const price = Number(f.Price);
  if (!PRODUCT_ID.test(productId)) throw new Error('מוצר בלי ProductId תקין' + where + '. מתקנים ב-Airtable ומריצים שוב.');
  if (!name) throw new Error('למוצר ' + productId + ' אין שם (Name).');
  if (!Number.isFinite(price) || price <= 0) throw new Error('למוצר ' + productId + ' אין מחיר תקין (Price).');
  if (seen.has(productId)) {
    throw new Error('המזהה ' + productId + ' מופיע פעמיים ב-Products' + (recordId ? ' (' + seen.get(productId) + ', ' + recordId + ')' : '') + '. משאירים רשומה אחת.');
  }
  seen.set(productId, recordId || '?');

  const category = clean(f.Category);
  const description = clean(f.Description);
  const inStock = f.InStock === true || f.InStock === 'true' || f.InStock === 1;
  const warranty = /אחריות\s+(\d+)\s+חודשים/u.exec(description);
  const brand = brandOf(name);

  const lines = [name, 'מק"ט: ' + productId];
  if (brand) lines.push('מותג: ' + brand);
  lines.push('קטגוריה: ' + (category || 'לא צוינה'));
  lines.push('מחיר: ' + money(price) + ' כולל מע"מ');
  lines.push('אחריות: ' + (warranty ? warranty[1] + ' חודשים' : 'לא צוינה בקטלוג'));
  lines.push('זמינות: ' + (inStock ? 'במלאי' : 'אזל מהמלאי כרגע'));
  if (description) lines.push('תיאור: ' + description);
  const text = lines.join('\n');
  if (text.length > MAX_TEXT) throw new Error('הטקסט של ' + productId + ' ארוך מ-' + MAX_TEXT + ' תווים. מקצרים את התיאור ב-Airtable.');

  products.push({ productId, name, brand, category, price, inStock, warrantyMonths: warranty ? Number(warranty[1]) : null, text });
}

products.sort((a, b) => a.productId.localeCompare(b.productId));
const runId = String($execution.id);
const updated = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());

return products.map((p) => ({
  json: {
    ...p,
    runId,
    updated,
    qdrantUrl, // בלי / בסוף. צמתי ה-HTTP שאחרי ההעלאה קוראים אותה מכאן
  },
}));
