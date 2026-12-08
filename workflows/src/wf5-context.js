// WF5b · צומת Code "בחירת קטעים" (Run Once for All Items). כאן נקבע אם השאלה "בתוך המדיניות".
// מקבל את תוצאות החיפוש ב-Qdrant (policies ו-products) עם הציון של כל קטע, ומשאיר רק קטעים מעל הסף שב"הגדרות" (minScore).
//   אין קטע מעל הסף  ← תשובה קבועה "אין לי מידע מדויק על זה. להעביר לנציג?" בלי לפנות ל-AI בכלל
//   החיפוש נכשל בשני האוספים ← הודעת תקלה זמנית (לא "אין מידע", כדי לא להסתיר תקלה)
//   יש קטעים    ← בונה <context> ל-AI, עם מזהה לכל מקור. רק המזהים האלה יתקבלו אחר כך בצומת "בדיקת התשובה"
// Why Code: סינון לפי ציון משני אוספים, איחוד, מיון, ניקוי תגיות מתוך הקטעים ובניית רשימת המקורות המותרים.
// הבדיקות המקומיות: tests/wf5-answer.test.js
const cfg = $('הגדרות').first().json || {};
const g = $('שומר סף').first().json;
const str = (v) => (v === null || v === undefined ? '' : String(v));
const num = (v, d, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : d;
};
// שני ספים (כויל מול 30 השיחות האמיתיות של 06.12): שאלות החנות קיבלו 0.45–0.60, ושאלות מחוץ לחנות עד 0.43.
// שאלה עם מילת נושא של החנות (משלוח, החזרה, אחריות…) עוברת מ-minScoreTopic, כל השאר רק מ-minScore.
// מעל הסף ה-AI עדיין עונה רק מתוך המקור, ו"בדיקת התשובה" פוסלת תשובה בלי מקור
const TOPIC = /(משלוח|שליח|לוקר|איסוף|אספקה|החזר|להחזיר|החלפ|זיכוי|ביטול|לבטל|אחריות|תיקון|חשבונית|קבלה|מסמך מס|תשלום|תשלומים|אשראי|העברה בנקאית|מע"מ|מע״מ|הזמנה|ההזמנה|מעקב|פרטיות)/u;
const topic = TOPIC.test(str(g.searchQuery || g.query));
const MIN_SCORE = topic ? num(cfg.minScoreTopic, 0.33, 0, 1) : num(cfg.minScore, 0.45, 0, 1);
// שאלה על סוג מוצר ("טלוויזיה" ← מסכים וטלוויזיות, לפי "שומר סף"): מוצר מאותה קטגוריה נכנס גם מתחת לסף, מ-minScoreProduct (0.2).
// מוצר מקטגוריה אחרת עדיין צריך את הסף הרגיל, כך שעכבר לא נכנס לשאלה על טלוויזיה
const CATS = Array.isArray(g.productCategories) ? g.productCategories.map(str).filter(Boolean) : [];
const PRODUCT_FLOOR = num(cfg.minScoreProduct, 0.2, 0, 1);
// 3.3: שאלה על טלוויזיה לא מקבלת מסך מחשב, ולהפך. בקטלוג אין שדה "סוג מוצר", ולכן לפי הגודל בשם או בטקסט:
// מ-40 אינץ' ומעלה = טלוויזיה, מתחת = מסך מחשב. מוצר בלי גודל כתוב נשאר (עדיף מוצר מיותר על פני מוצר חסר)
const KIND = g.productKind === 'tv' || g.productKind === 'monitor' ? g.productKind : '';
const TV_MIN_INCH = 40;
function inches(h) {
  const m = /(\d{2,3}(?:\.\d)?)\s*(?:אינץ|inch|")/u.exec(h.title + ' ' + h.text);
  return m ? Number(m[1]) : NaN;
}
function rightKind(h) {
  if (!KIND || h.kind !== 'product' || h.category !== 'מסכים וטלוויזיות') return true;
  const size = inches(h);
  if (!Number.isFinite(size)) return true;
  return KIND === 'tv' ? size >= TV_MIN_INCH : size < TV_MIN_INCH;
}
const passes = (h) => rightKind(h) && (h.score >= MIN_SCORE || (h.kind === 'product' && CATS.includes(h.category) && h.score >= PRODUCT_FLOOR));
const TOP_K = num(cfg.topK, 4, 1, 10);
const MAX_TEXT = 1500;
const safe = (s, n) => str(s).replace(/[<>]/gu, ' ').replace(/\s+\n/gu, '\n').trim().slice(0, n);
const he = g.lang !== 'en';

function read(nodeName, kind) {
  let items;
  try {
    items = $(nodeName).all();
  } catch (e) {
    return { failed: true, hits: [] };
  }
  const hits = [];
  let failed = false;
  for (const it of items) {
    const j = (it && it.json) || {};
    if (j.error) {
      failed = true;
      continue;
    }
    const doc = j.document || {};
    const md = doc.metadata || {};
    const score = Number(j.score);
    if (!Number.isFinite(score)) continue;
    if (kind === 'policy' && /^POL-[A-Z]+$/u.test(str(md.docId))) {
      hits.push({ kind, id: str(md.docId), title: str(md.title) || str(md.docId), heading: str(md.heading), text: str(doc.pageContent), score });
    }
    if (kind === 'product' && /^[A-Z0-9][A-Z0-9-]{2,30}$/u.test(str(md.productId)) && !/^POL-/u.test(str(md.productId))) {
      hits.push({ kind, id: str(md.productId), title: str(md.name) || str(md.productId), heading: '', category: str(md.category), text: str(doc.pageContent), score });
    }
  }
  return { failed: failed && !hits.length, hits };
}

const pol = read('חיפוש במדיניות', 'policy');
const prod = read('חיפוש במוצרים', 'product');
const seen = new Set();
const picked = [...pol.hits, ...prod.hits]
  .filter(passes)
  .sort((a, b) => b.score - a.score)
  .filter((h) => {
    const k = h.id + '|' + h.heading;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  })
  .slice(0, TOP_K);
const best = Math.max(0, ...[...pol.hits, ...prod.hits].map((h) => h.score));

const base = { ...g, bestScore: Math.round(best * 1000) / 1000, minScore: MIN_SCORE, topic };
if (!picked.length) {
  if (pol.failed && prod.failed) {
    return [{ json: { ...base, hasContext: false, kind: 'error', reply: he ? 'יש תקלה זמנית בחיפוש המידע. אפשר לנסות שוב בעוד כמה דקות, או לכתוב /human לנציג.' : 'Our information search has a temporary problem. Please try again in a few minutes, or type /human for an agent.', sources: [], context: '' } }];
  }
  return [{ json: { ...base, hasContext: false, kind: 'noinfo', why: 'below_threshold', reply: he ? 'אין לי מידע מדויק על זה. להעביר לנציג?' : "I don't have accurate information about that. Shall I pass you to an agent?", offer: true, offerReason: 'שאלה שאין עליה מידע במדיניות', sources: [], context: '' } }];
}

const sources = [];
for (const h of picked) if (!sources.some((s) => s.id === h.id)) sources.push({ id: h.id, title: h.title, kind: h.kind });
const context = picked
  .map((h) => '<source id="' + h.id + '" title="' + safe(h.title, 80) + '">\n' + safe(h.text, MAX_TEXT) + '\n</source>')
  .join('\n\n');
return [{ json: { ...base, hasContext: true, kind: 'question', sources, context } }];
