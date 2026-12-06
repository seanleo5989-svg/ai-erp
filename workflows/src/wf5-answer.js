// WF5b · צומת Code "בדיקת התשובה" (Run Once for All Items). הבדיקה שאחרי ה-AI, בקוד ולא בפרומפט.
// התשובה של ה-AI עוברת ללקוח רק אם כל אלה נכונים:
//   1. ה-AI החזיר JSON תקין: answer, sourceDocId, confident
//   2. confident = true
//   3. sourceDocId הוא אחד המקורות שנשלפו בפועל ("בחירת קטעים"). מקור שהמציא ← נפסל
//   4. אין בתשובה קישור, מייל או טלפון שלא מופיעים במקור, ואין מספר (2 ספרות ומעלה) שלא מופיע במקור או בשאלה
//   5. אין הבטחה להנחה, קופון או פיצוי
// אחרת: התשובה הקבועה "אין לי מידע מדויק על זה. להעביר לנציג?". שורת המקור "📄 לפי: …" נוספת כאן מהמקור, לא מה-AI.
// Why Code: אלה הכללים שמגדירים "יצא מהמדיניות". כך הם נאכפים גם כשהמודל לא מציית לפרומפט.
// הבדיקות המקומיות: tests/wf5-answer.test.js
const ctx = $('בחירת קטעים').first().json;
const raw = ($input.first() || { json: {} }).json || {};
const str = (v) => (v === null || v === undefined ? '' : String(v));
const he = ctx.lang !== 'en';
const MAX_ANSWER = 700;

function parse(v) {
  if (v && typeof v === 'object') return v.output && typeof v.output === 'object' ? v.output : v;
  const s = str(v).trim().replace(/^```(?:json)?\s*/iu, '').replace(/```$/u, '').trim();
  try {
    return JSON.parse(s);
  } catch (e) {
    return null;
  }
}
const out = parse(raw.output);
const sources = new Map((ctx.sources || []).map((s) => [s.id, s]));
// סמלי המקור (📄 ו-📦) שמורים לשורת המקור שהקוד מוסיף. אם ה-AI כתב אותם בעצמו, הם נמחקים, כדי שלא יופיעו פעמיים
let answer = str(out && out.answer)
  .replace(/^\s*(📄|📦)?\s*(לפי|מקור|source)\s*:.*$/gimu, '')
  .replace(/[ \t]*(?:📄|📦)\uFE0F?/gu, '')
  .replace(/\n{3,}/gu, '\n\n')
  .trim();
const sourceId = str(out && out.sourceDocId).trim().toUpperCase();
const allowed = (str(ctx.context) + '\n' + str(ctx.query)).toLowerCase();
const digitsOf = (s) => s.replace(/[,\s]/gu, '');

function why() {
  if (raw.error || !out) return 'ai_error';
  if (!answer) return 'empty';
  if (out.confident !== true) return 'not_confident';
  if (!sources.has(sourceId)) return 'bad_source';
  const contacts = answer.match(/https?:\/\/[^\s)]+|www\.[^\s)]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?<!\d)0\d{1,2}-?\d{3}-?\d{4}(?!\d)|\*\d{3,5}/giu) || [];
  if (contacts.some((c) => !allowed.includes(c.toLowerCase().replace(/[.,;:!?]+$/u, '')))) return 'invented_contact';
  const allowedDigits = digitsOf(allowed);
  const numbers = answer.match(/\d[\d,]*\d/gu) || [];
  if (numbers.some((x) => !allowedDigits.includes(digitsOf(x)))) return 'invented_number';
  if (/(\d+\s*%|אחוז)\s*הנחה|קוד\s*(קופון|הנחה)|ניתן\s+לכם\s+פיצוי|נפצה|discount\s+code|\d+\s*%\s*off/iu.test(answer)) return 'promise';
  return '';
}

const reason = why();
if (reason) {
  return [{ json: { ...ctx, kind: 'noinfo', why: reason, reply: he ? 'אין לי מידע מדויק על זה. להעביר לנציג?' : "I don't have accurate information about that. Shall I pass you to an agent?", offer: true, offerReason: 'שאלה שאין עליה מידע במדיניות', source: '', context: undefined } }];
}

if (answer.length > MAX_ANSWER) {
  const cut = answer.slice(0, MAX_ANSWER);
  const end = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('\n'), cut.lastIndexOf('!'), cut.lastIndexOf('?'));
  answer = (end > 200 ? cut.slice(0, end + 1) : cut).trim();
}
const src = sources.get(sourceId);
const line = src.kind === 'product'
  ? (he ? '📦 לפי: קטלוג המוצרים' : '📦 Source: product catalog')
  : (he ? '📄 לפי: ' : '📄 Source: ') + src.title;
return [{ json: { ...ctx, kind: 'answer', why: '', reply: answer + '\n\n' + line, source: src.id, sourceTitle: src.title, offer: false, context: undefined } }];
