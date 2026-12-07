// WF4a · צומת Code "בניית המייל" (Run Once for All Items).
// מקבל: את תשובת המודל, או את פלט השגיאה שלו. ההקשר מגיע מ"הכנת הפנייה" ומ"הגדרות".
// מחזיר: נמען, נושא ו-HTML מוכנים לשליחה, והערה לליד.
// המודל כותב רק נושא וטקסט. המחירים, הקישור לתשלום, החתימה ושורת ההסרה מתווספים כאן בקוד.
// תשובה שחורגת מהכללים מוחלפת בנוסח קבוע, בלי AI.
// בדיקות מקומיות: tests/wf4a.test.js
const ctx = $('הכנת הפנייה').first().json;
const cfg = $('הגדרות').first().json;
const ai = $input.first().json || {};
const text = (v) => (v == null ? '' : String(v));
const clip = (v, n) => {
  const s = text(v).replace(/\s+/gu, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const esc = (v) => text(v).replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const brand = text(cfg.brandName) || 'Shon Electronics';

// תשובת המודל יכולה להגיע בכמה מבנים (טקסט JSON או אובייקט). מחפשים אובייקט עם subject ו-body.
function findDraft(v, depth) {
  if (v == null || depth > 6) return null;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s.startsWith('{')) return null;
    try { return findDraft(JSON.parse(s), depth + 1); } catch (e) { return null; }
  }
  if (Array.isArray(v)) {
    for (const x of v) { const r = findDraft(x, depth + 1); if (r) return r; }
    return null;
  }
  if (typeof v === 'object') {
    if (typeof v.subject === 'string' && typeof v.body === 'string') return v;
    for (const k of Object.keys(v)) { const r = findDraft(v[k], depth + 1); if (r) return r; }
  }
  return null;
}

// מה אסור שיופיע בטקסט של המודל. הכתובות, המחירים והקישור מגיעים רק מהקוד.
function problemsIn(s) {
  const found = [];
  if (/(https?:\/\/|www\.)|\b[\w-]+\.(com|net|org|io|co\.il|example)\b/iu.test(s)) found.push('קישור');
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/u.test(s)) found.push('כתובת מייל');
  if (/(\+?972|\b0)\d{1,2}[-\s]?\d{3}[-\s]?\d{4}\b/u.test(s)) found.push('מספר טלפון');
  if (/<\/?[a-z!][^>]*>/iu.test(s)) found.push('HTML');
  if (/₪|ש["״]ח|שקל|\bNIS\b|\bILS\b/iu.test(s)) found.push('מחיר');
  return found;
}

const draft = ai.error ? null : findDraft(ai, 0);
const reasons = [];
if (ai.error) reasons.push('המודל לא ענה: ' + clip(ai.error.message || ai.error, 120));
else if (!draft) reasons.push('תשובת המודל לא במבנה הצפוי');
let subject = draft ? clip(draft.subject, 200).replace(/^(פרסומת\s*[:|\-–]\s*)/u, '') : '';
let body = draft ? text(draft.body).replace(/\r\n/gu, '\n').trim() : '';
if (draft) {
  if (subject.length < 3 || subject.length > 90) reasons.push('אורך הנושא');
  if (body.length < 40 || body.length > 1500) reasons.push('אורך הטקסט');
  const bad = problemsIn(subject + '\n' + body);
  if (bad.length) reasons.push('בטקסט יש ' + bad.join(', '));
}

const byId = new Map((ctx.products || []).map((p) => [p.ProductId, p]));
let chosen = draft && Array.isArray(draft.productIds)
  ? [...new Set(draft.productIds.map(text))].filter((id) => byId.has(id)).slice(0, 3).map((id) => byId.get(id))
  : [];

const usedFallback = reasons.length > 0;
if (usedFallback) {
  // נוסח קבוע: עובד גם בלי המודל, ולא ממציא כלום
  chosen = (ctx.products || []).slice(0, 3);
  const topic = clip(ctx.interest, 60);
  subject = topic ? `לגבי ${topic}` : `תודה שפניתם ל-${brand}`;
  body = [
    topic ? `תודה שהשארתם פרטים בנושא "${topic}".` : 'תודה שהשארתם פרטים באתר שלנו.',
    chosen.length
      ? 'ריכזנו כאן מוצרים שיכולים להתאים, עם המחיר העדכני.'
      : 'נשמח לשמוע עוד על מה שאתם מחפשים, כדי להציע את המוצר המתאים.',
    'אפשר להשיב למייל הזה עם כל שאלה, ונחזור אליכם.',
  ].join('\n\n');
}

// קישור לתשלום (סימולציה). מזהה הרשומה בלבד, בלי מייל או שם בכתובת.
const base = text(cfg.paymentPageUrl).trim();
const paymentUrl = /^https:\/\/[^\s"'<>]+$/u.test(base)
  ? `${base}${base.includes('?') ? '&' : '?'}lead=${encodeURIComponent(ctx.leadId)}${chosen[0] ? '&product=' + encodeURIComponent(chosen[0].ProductId) : ''}`
  : '';

const price = (n) => `${Number(n).toLocaleString('en-US')} ₪`;
const P = 'margin:0 0 12px';
const parts = [];
parts.push('<div dir="rtl" lang="he" style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;text-align:right;max-width:600px">');
if (ctx.testMode) {
  parts.push(`<p style="${P};background:#fff4ce;border:1px solid #e0b400;padding:8px 12px;border-radius:6px;font-size:13px">מייל בדיקה: בהרצה אמיתית הוא היה נשלח אל ${esc(ctx.email)}.</p>`);
}
parts.push(`<p style="${P}">שלום ${esc(ctx.firstName || '')},</p>`.replace(' ,', ','));
for (const para of body.split(/\n\s*\n/u).map((x) => x.trim()).filter(Boolean)) {
  parts.push(`<p style="${P}">${esc(para).replace(/\n/gu, '<br>')}</p>`);
}
if (chosen.length) {
  parts.push('<ul style="margin:0 0 16px;padding:0 20px 0 0">');
  for (const p of chosen) {
    parts.push(`<li style="margin:0 0 8px"><strong>${esc(p.Name)}</strong> · ${esc(price(p.Price))}<br><span style="color:#555;font-size:14px">${esc(clip(p.Description, 140))}</span></li>`);
  }
  parts.push('</ul>');
}
if (paymentUrl) {
  parts.push(`<p style="${P}"><a href="${esc(paymentUrl)}" style="display:inline-block;background:#0b5cad;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">להזמנה ולתשלום</a></p>`);
  parts.push(`<p style="${P};color:#555;font-size:13px">עמוד התשלום הוא הדגמה: לא יבוצע חיוב אמיתי.</p>`);
}
parts.push(`<p style="margin:16px 0 0">בברכה,<br>צוות ${esc(brand)}<br><span style="color:#555;font-size:13px">${esc([cfg.brandTagline, cfg.brandPhone, cfg.brandAddress].filter(Boolean).join(' · '))}</span></p>`);
parts.push(`<p style="margin:16px 0 0;color:#666;font-size:12px">קיבלתם את המייל כי השארתם פרטים באתר ${esc(brand)}. לא רוצים לקבל מאיתנו מיילים? השיבו למייל הזה במילה "הסר", ולא נפנה אליכם שוב.</p>`);
parts.push('</div>');

const label = text(cfg.adLabel).trim();
const fullSubject = `${ctx.testMode ? '[בדיקה] ' : ''}${label ? label + ': ' : ''}${subject}`;
const ids = chosen.map((p) => p.ProductId);
const SOURCE_LABEL = { qdrant: 'לפי חיפוש ב-Qdrant', keywords: 'לפי מילים מהקטלוג' };
const noteLine = [
  `מייל ראשון נשלח${ctx.testMode ? ' לכתובת הבדיקה, לא לליד' : ''}`,
  `מוצרים: ${ids.join(', ') || 'אין'}${ids.length && SOURCE_LABEL[ctx.productSource] ? ' (' + SOURCE_LABEL[ctx.productSource] + ')' : ''}`,
  usedFallback ? `נוסח קבוע בלי AI (${reasons.join('; ')})` : 'נוסח AI',
].join('. ');

return [{
  json: {
    leadId: ctx.leadId,
    to: ctx.to,
    subject: fullSubject,
    html: parts.join('\n'),
    productIds: ids,
    paymentUrl,
    usedFallback,
    fallbackReason: reasons.join('; '),
    testMode: ctx.testMode,
    prevNotes: ctx.prevNotes || '',
    productSource: ctx.productSource || '',
    noteLine,
  },
}];
