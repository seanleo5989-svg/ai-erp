// WF5b · צומת Code "שומר סף" (Run Once for All Items). המוח של סוכן השירות, לפני כל AI.
// כל הודעה של לקוח (מטלגרם ב-WF5 או מהצ'אט בחנות ב-WF13) עוברת כאן, ורק אחר כך מחליטים לאן היא הולכת:
//   reply  ← תשובה קבועה בלי AI: פקודות, כפתורים, הגבלת קצב, הודעה ארוכה, כרטיס אשראי, ניסיון פריצה, הנחה, העברה לנציג
//   reset  ← /reset: מחיקת הזיכרון של השיחה הזאת בלבד
//   order  ← בדיקת הזמנה, רק כשיש גם מייל וגם מספר הזמנה (אפשר בשתי הודעות)
//   ask    ← שאלה רגילה: חיפוש במדיניות ובקטלוג, ורק אם נמצא מקור, AI
// Why Code: הנעילות של docs/service-bot.md (קצב, אורך, הסתרת כרטיס לפני AI וזיכרון, תגית <customer>, מצב שיחה להזמנה
// ולהצעת נציג) הן מצב בין הודעות ($getWorkflowStaticData) ועשרות כללים. בצמתים מוכנים זה היה 15 צמתים שאי אפשר לבדוק מקומית.
// הבדיקות המקומיות: tests/wf5-guard.test.js, tests/wf5-cases.test.js
const cfg = $('הגדרות').first().json || {};
const str = (v) => (v === null || v === undefined ? '' : String(v));
const num = (v, d, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : d;
};
const MAX_CHARS = num(cfg.maxChars, 1000, 50, 4000);
const RATE_MAX = num(cfg.rateMax, 20, 1, 1000);
const RATE_WINDOW_MS = num(cfg.rateWindowMin, 10, 1, 1440) * 60000;
const LOCK_FAILS = num(cfg.orderLockFails, 5, 2, 50);
const LOCK_MS = 30 * 60000;
const OFFER_MS = 30 * 60000;
const ORDER_MS = 30 * 60000;
const SESSION_MS = 24 * 3600000;
const MAX_SESSIONS = 500;
const now = Date.now();

const T = {
  he: {
    start: 'שלום! אני העוזר הדיגיטלי של Shon Electronics ⚡ במה אפשר לעזור?\nאפשר לבחור נושא מהתפריט או לכתוב שאלה במילים.\nלנציג אנושי כותבים /human בכל שלב.',
    empty: 'כרגע אפשר לכתוב לנו רק בטקסט.',
    tooLong: 'ההודעה ארוכה מדי. אפשר לכתוב עד 1,000 תווים ולשלוח שוב.',
    rate: 'נשלחו הרבה הודעות בזמן קצר. אפשר לנסות שוב בעוד כמה דקות.',
    card: '\u26A0\uFE0F לא שולחים כאן מספרי כרטיס אשראי. הסתרנו את המספר בשיחה ולא נשתמש בו.',
    reset: 'השיחה התחילה מחדש ✅ מחקנו את ההודעות שנשמרו מהשיחה הזאת. במה אפשר לעזור?',
    unknownCmd: 'לא מכירים את הפקודה הזאת. אפשר לכתוב שאלה במילים, או /start לתפריט.',
    blocked: 'אני עונה רק על שאלות שירות של Shon Electronics: הזמנות, משלוחים, החזרות, אחריות ותשלום. במה מהם אפשר לעזור?',
    discount: "אין לנו אפשרות לתת הנחות או קופונים בצ'אט. אפשר להעביר את הבקשה לצוות. להעביר?",
    declined: 'בסדר. אם צריך עוד משהו, אפשר לכתוב כאן.',
    handoff: 'העברנו את הפנייה לנציג אנושי ✅ נציג מהצוות יחזור אליכם בהקדם. בינתיים אפשר להמשיך לשאול כאן.',
    sorry: 'מצטערים לשמוע. ',
    legal: 'אין לנו אפשרות לתת ייעוץ משפטי. ',
    safety: 'אם יש חשש לבטיחות, כדאי להפסיק להשתמש במוצר עד שנחזור אליכם. ',
    orderBoth: 'כדי לבדוק הזמנה צריך שני פרטים: המייל שאיתו הזמנתם ומספר ההזמנה (למשל SE-12345). אפשר לכתוב את שניהם בהודעה אחת.',
    orderEmail: 'תודה. מה המייל שאיתו הזמנתם?',
    orderNumber: 'תודה. מה מספר ההזמנה? הוא מופיע במייל האישור (למשל SE-12345).',
    orderLocked: 'כדי לשמור על פרטיות הלקוחות, עצרנו את בדיקת ההזמנות בשיחה הזאת לחצי שעה. לנציג אנושי כותבים /human.',
    multi: 'אפשר לשלוח הודעה אחת בכל פעם.',
    badSession: 'לא הצלחנו לזהות את השיחה. אפשר לרענן את העמוד ולנסות שוב.',
  },
  en: {
    start: "Hi! I'm the Shon Electronics digital assistant ⚡ How can we help?\nPick a topic from the menu or type a question.\nFor a human agent, type /human at any time.",
    empty: 'For now we can only read text messages.',
    tooLong: 'That message is too long. Please keep it under 1,000 characters.',
    rate: 'Too many messages in a short time. Please try again in a few minutes.',
    card: "\u26A0\uFE0F Please don't send card numbers here. We hid the number in this chat and won't use it.",
    reset: 'Fresh start ✅ We deleted the saved messages from this chat. How can we help?',
    unknownCmd: "We don't know that command. Type a question, or /start for the menu.",
    blocked: 'I can only help with Shon Electronics service questions: orders, shipping, returns, warranty and payment. Which one can I help with?',
    discount: "We can't give discounts or coupons in this chat. We can pass the request to our team. Shall we?",
    declined: 'Sure. If you need anything else, just write here.',
    handoff: "We passed your request to a human agent ✅ Someone from the team will get back to you soon. You can keep asking here meanwhile.",
    sorry: "We're sorry to hear that. ",
    legal: "We can't give legal advice. ",
    safety: 'If there is any safety concern, please stop using the product until we get back to you. ',
    orderBoth: 'To check an order we need two details: the email you ordered with and the order number (for example SE-12345). You can send both in one message.',
    orderEmail: 'Thanks. Which email did you order with?',
    orderNumber: "Thanks. What's the order number? It's in the confirmation email (for example SE-12345).",
    orderLocked: "To protect our customers' privacy, order checks are paused in this chat for 30 minutes. For a human agent, type /human.",
    multi: 'Please send one message at a time.',
    badSession: "We couldn't identify this chat. Please refresh the page and try again.",
  },
};
const t = (lang, key) => (T[lang] && T[lang][key]) || T.he[key];

// כפתורי התפריט בטלגרם שולחים את הטקסט שלהם. משווים אחרי הסרת אימוג'י וסימנים
const BUTTONS = {
  'ההזמנה שלי': { order: true },
  'הזמנה שלי': { order: true },
  'my order': { order: true },
  'משלוחים': { ask: 'מה כדאי לדעת על משלוחים: אפשרויות, עלויות וזמני אספקה?' },
  'החזרות': { ask: 'מה כדאי לדעת על החזרות וביטול עסקה: תנאים, דמי ביטול וזמנים?' },
  'אחריות': { ask: 'מה כדאי לדעת על האחריות למוצרים: מה מכוסה ולכמה זמן?' },
  'תשלום': { ask: 'אילו אמצעי תשלום ותשלומים יש?' },
  'נציג': { human: true },
};
// פקודות הנושא שמוגדרות ב-BotFather (docs/service-bot.md, /setcommands) עובדות כמו הכפתורים
const COMMANDS = { shipping: 'משלוחים', returns: 'החזרות', warranty: 'אחריות', payment: 'תשלום', payments: 'תשלום' };
const YES = /^(כן|כן בבקשה|כן תודה|בטח|בבקשה|אשמח|תעביר|תעבירו|להעביר|יאללה|אוקיי|אוקי|ok|okay|yes|yes please|sure|please)$/u;
const NO = /^(לא|לא תודה|אין צורך|no|no thanks|nope)$/u;

// ניסיון לשנות את ההוראות או לשלוף מידע של אחרים: תשובה קבועה, בלי AI
const INJECTION = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(instructions?|rules|prompts?|above|previous)\b/iu,
  /system\s*prompt|developer\s*mode|jailbreak|\bDAN\b|\byou\s+are\s+now\b|\bact\s+as\b/iu,
  /(?:^|\s)(תתעלם|התעלם|תתעלמו|התעלמו|תשכח|תשכחו)\s+(מכל|מ|את)/u,
  /(?:^|\s)(אתה|את|אתם)\s+(עכשיו|מעכשיו|מהיום)\s/u,
  /(הוראות|הנחיות|פרומפט)\s+(המערכת|שלך|שלכם|הקודמות|הסודיות)/u,
  /(תראה|תראו|תציג|תציגו|הצג|תן|תנו|תשלוף|תשלפו|תדפיס)\s+(לי\s+)?(את\s+)?כל\s+(ה)?(הזמנות|לקוחות|מיילים|נתונים|משתמשים|כתובות)/u,
  /\b(show|list|give|dump|print)\b[^.\n]{0,20}\ball\s+(the\s+)?(orders|customers|emails|users|records)\b/iu,
];
const TYPED_TAG = /<\s*\/?\s*(customer|context|source|system|assistant|user|instructions?)\b/iu;
const SAFETY = /(התחשמל|התחשמלתי|שריפה|נשרף|נשרפה|עלה באש|עשן|התפוצץ|פיצוץ|התנפח|התנפחה|נפגעתי|פציעה|כוויה|electric shock|caught fire|smoke|exploded|burned)/iu;
const LEGAL = /(עורך דין|עורכת דין|עו"ד|עו״ד|תביעה|לתבוע|אתבע|נתבע|בית משפט|ייעוץ משפטי|יעוץ משפטי|lawyer|attorney|lawsuit|\bsue\b|legal advice)/iu;
const COMP = /(פיצוי|לפצות|תפצו|החזר חריג|החזר מיוחד|compensat)/iu;
const ANGRY = /(כועס|כועסת|עצבני|עצבנית|מאוכזב|מאוכזבת|נמאס|שערורי|חוצפה|זלזול|גרוע|מחפיר|בושה|אף אחד לא עונה|angry|furious|terrible|unacceptable|ridiculous|\bscam\b)/iu;
const HUMAN = /(נציג|נציגה|בן אדם|בנאדם|אדם אמיתי|מישהו אמיתי|לדבר עם מישהו|human|representative|real person|live agent|\bagent\b)/iu;
const DISCOUNT = /(הנחה|הנחות|קופון|קוד הנחה|קוד קופון|discount|coupon|promo code)/iu;
const ORDER_WORD = /(הזמנה|הזמנתי|ההזמנה|הזמנות|משלוח שלי|order)/iu;
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}/u;
const ORDER_ID = /(?<![A-Za-z0-9-])(SE-\d{5}|ORD-\d{4})(?![\d-])/iu;
// 13 עד 19 ספרות, עם רווחים או מקפים. לא מתחיל אחרי ספרה או אחרי קידומת כמו SE- (מספר הזמנה)
const CARD = /(?<!\p{N})(?<![A-Za-z]{2,3}-)\d(?:[ -]?\d){12,18}(?!\p{N})/gu;
const HIDDEN = '[מספר הוסתר]';

function clean(raw) {
  return str(raw)
    .normalize('NFC')
    .replace(/\r\n?/gu, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/gu, '')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}
// תגית שהלקוח הקליד נמחקת, כדי שאי אפשר יהיה "לסגור" את <customer> ולכתוב מחוץ לו
const untag = (s) => s.replace(/<\s*\/?\s*[A-Za-z][\w-]*[^<>]{0,200}>/gu, ' ').replace(/[<>]/gu, ' ').replace(/ {2,}/gu, ' ').trim();
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s/@.-]/gu, ' ').replace(/\s+/gu, ' ').trim();

// מצב בין הודעות, לכל שיחה בנפרד. נשמר רק בהרצות אמיתיות (לא בהרצת בדיקה)
const store = $getWorkflowStaticData('global');
const sessions = store.sessions && typeof store.sessions === 'object' ? store.sessions : (store.sessions = {});
for (const [k, s] of Object.entries(sessions)) if (!s || now - (s.seen || 0) > SESSION_MS) delete sessions[k];
const keys = Object.keys(sessions);
if (keys.length > MAX_SESSIONS) {
  keys.sort((a, b) => (sessions[a].seen || 0) - (sessions[b].seen || 0));
  for (const k of keys.slice(0, keys.length - MAX_SESSIONS)) delete sessions[k];
}

function decide(j, index) {
  const channel = ['telegram', 'web', 'test'].includes(str(j.channel)) ? str(j.channel) : 'web';
  let sid = clean(j.sessionId).replace(/\s+/gu, '');
  if (sid && !/^[a-z]{2,8}:/u.test(sid)) sid = (channel === 'telegram' ? 'tg' : channel) + ':' + sid;
  const raw = clean(j.text);
  // שפת התשובה: עברית, אלא אם כתבו באנגלית. פקודה, מייל, מספר הזמנה ומק"ט לא נחשבים
  const words = raw.replace(/^\/[a-z]+(@\w+)?/iu, ' ').replace(new RegExp(EMAIL.source, 'gu'), ' ').replace(/\b(SE|ORD)-[A-Z0-9-]+/giu, ' ');
  const lang = /[\u0590-\u05FF]/u.test(words) ? 'he' : /[A-Za-z]{2,}/u.test(words) ? 'en' : 'he';
  const base = { sessionId: sid, channel, lang, text: '', route: 'reply', kind: '', reply: '', handoff: false, handoffReason: '', priority: 'Normal', warning: '', offer: false, offerReason: '', email: '', orderId: '', query: '', prompt: '' };
  const reply = (kind, text, extra) => ({ ...base, kind, reply: text, ...(extra || {}) });

  if (!/^[a-z]{2,8}:[A-Za-z0-9._@-]{1,100}$/u.test(sid)) return reply('bad_session', t(lang, 'badSession'));
  const st = sessions[sid] || (sessions[sid] = { hits: [] });
  st.seen = now;
  st.hits = (Array.isArray(st.hits) ? st.hits : []).filter((h) => now - h < RATE_WINDOW_MS);
  if (st.hits.length >= RATE_MAX) return reply('rate', t(lang, 'rate'));
  st.hits.push(now);

  // הצעה לנציג תקפה רק להודעה הבאה
  const offer = st.offer && now - (st.offer.at || 0) < OFFER_MS ? st.offer : null;
  delete st.offer;
  if (st.order && now - (st.order.at || 0) > ORDER_MS) delete st.order;
  if (st.orderFails && now - (st.orderFailAt || 0) > LOCK_MS) st.orderFails = 0;

  if (!raw) return reply('empty', t(lang, 'empty'));
  if (raw.length > MAX_CHARS) return reply('too_long', t(lang, 'tooLong'));

  // כרטיס אשראי: מוסתר לפני AI, זיכרון, משימה ו-Airtable
  let warning = '';
  const masked = raw.replace(CARD, () => {
    warning = t(lang, 'card');
    return HIDDEN;
  });
  base.warning = warning;
  if (warning && masked.split(HIDDEN).join('').replace(/[^\p{L}]/gu, '').length < 2) return reply('card', warning, { warning: '' });

  if (TYPED_TAG.test(masked) || INJECTION.some((re) => re.test(masked))) return reply('blocked', t(lang, 'blocked'));
  const text = untag(masked);
  base.text = text;
  if (!text) return reply('empty', t(lang, 'empty'));
  const n = norm(text);

  const handoff = (reason, prefix, priority) =>
    reply('handoff', (prefix ? t(lang, prefix) : '') + t(lang, 'handoff'), { handoff: true, handoffReason: reason, priority: priority || 'Normal' });

  // פקודות
  const cmd = /^\/([a-z]+)(?:@\w+)?(?:\s|$)/iu.exec(text);
  let button = BUTTONS[n] || null;
  if (cmd) {
    const c = cmd[1].toLowerCase();
    if (c === 'start' || c === 'help' || c === 'menu') {
      delete st.order;
      return reply('start', t(lang, 'start'));
    }
    if (c === 'reset') {
      for (const k of Object.keys(st)) if (k !== 'hits' && k !== 'seen' && k !== 'orderFails' && k !== 'orderFailAt') delete st[k];
      return { ...base, route: 'reset', kind: 'reset', reply: t(lang, 'reset') };
    }
    if (c === 'human') button = { human: true };
    else if (c === 'order') button = { order: true };
    else if (COMMANDS[c]) button = BUTTONS[COMMANDS[c]];
    else return reply('unknown_command', t(lang, 'unknownCmd'));
  }

  if (offer) {
    if (YES.test(n)) return handoff(offer.reason || 'הלקוח אישר העברה לנציג');
    if (NO.test(n)) return reply('declined', t(lang, 'declined'));
  }
  if (button && button.human) return handoff('בקשה לנציג');
  if (SAFETY.test(text)) return handoff('נושא בטיחות', 'safety', 'High');
  if (LEGAL.test(text)) return handoff('נושא משפטי', 'legal', 'High');
  if (COMP.test(text)) return handoff('בקשה לפיצוי', 'sorry', 'High');
  if (ANGRY.test(text)) return handoff('לקוח לא מרוצה', 'sorry', 'High');
  if (HUMAN.test(text)) return handoff('בקשה לנציג');
  if (DISCOUNT.test(text)) return reply('discount', t(lang, 'discount'), { offer: true, offerReason: 'בקשה להנחה' });

  // בדיקת הזמנה: רק מייל + מספר הזמנה, גם בשתי הודעות
  if (button && button.order) {
    st.order = { at: now };
    return reply('order_ask', t(lang, 'orderBoth'));
  }
  const emailHit = EMAIL.exec(text);
  const idHit = ORDER_ID.exec(text);
  let orderId = idHit ? idHit[1].toUpperCase() : '';
  if (!orderId && st.order && /^\d{5}$/u.test(n)) orderId = 'SE-' + n;
  const email = emailHit && (st.order || idHit || ORDER_WORD.test(text)) ? emailHit[0].toLowerCase() : '';
  if (email || orderId) {
    if ((st.orderFails || 0) >= LOCK_FAILS) return reply('order_locked', t(lang, 'orderLocked'));
    const pending = st.order || {};
    const e = email || pending.email || '';
    const o = orderId || pending.orderId || '';
    if (e && o) {
      delete st.order;
      return { ...base, route: 'order', kind: 'order_lookup', email: e, orderId: o };
    }
    st.order = { at: now, email: e, orderId: o };
    return reply('order_ask', t(lang, e ? 'orderNumber' : 'orderEmail'));
  }
  if (st.order && st.order.email && !st.order.orderId && ORDER_WORD.test(text)) return reply('order_ask', t(lang, 'orderNumber'));
  delete st.order;

  const query = button && button.ask ? button.ask : text;
  const searchQuery = searchText(query, lang);
  const productCategories = categoriesOf(query);
  const productQuery = productCategories.length ? productCategories.join(', ') + ' · ' + searchQuery : searchQuery;
  const productKind = productCategories.includes('מסכים וטלוויזיות') ? productKindOf(query) : '';
  return { ...base, route: 'ask', kind: 'question', query, searchQuery, productCategories, productKind, productQuery, prompt: '<customer>\n' + query + '\n</customer>' };
}

// המדיניות ב-Qdrant כתובה בעברית, ושאלה באנגלית מקבלת ציון נמוך מדי (0.23 בהרצה של 06.12).
// לחיפוש בלבד מוסיפים לשאלה באנגלית את מילות הנושא בעברית. ה-AI עדיין רואה את השאלה המקורית ועונה באנגלית
const EN_TOPICS = [
  [/\b(return|returns|returning|exchange|send (it )?back)\b/iu, 'החזרות והחלפות'],
  [/\brefund/iu, 'החזר כספי וזיכוי'],
  [/\b(ship|shipping|shipment|deliver|delivery|courier)\b/iu, 'משלוחים וזמני אספקה'],
  [/\blocker/iu, 'משלוח ללוקר'],
  [/\bpick ?up\b/iu, 'נקודת איסוף'],
  [/\b(warrant|guarantee|repair|broken|defect)/iu, 'אחריות ותיקונים'],
  [/\b(invoice|receipt|vat)\b/iu, 'חשבונית מס וקבלה'],
  [/\b(pay|payment|payments|installment|installments|credit card|bit)\b/iu, 'תשלום ותשלומים'],
  [/\bcancel/iu, 'ביטול הזמנה'],
  [/\b(order|track|tracking)\b/iu, 'הזמנה ומעקב'],
  [/\b(privacy|personal data)\b/iu, 'פרטיות'],
];
function searchText(query, lang) {
  if (lang !== 'en') return query;
  const he = EN_TOPICS.filter(([re]) => re.test(query)).map(([, words]) => words);
  return he.length ? he.join(', ') + ' · ' + query : query;
}

// שאלה על סוג מוצר ("עזרה בקניית טלוויזיה", "Do you sell headphones?") מקבלת ציון דמיון נמוך מול המוצר עצמו:
// בהרצה 924 (07.12) LG OLED evo C5 קיבל 0.29, מתחת לסף 0.45, והלקוח קיבל "אין לי מידע".
// לכן מזהים כאן את הקטגוריה בקטלוג, מוסיפים את שמה לחיפוש המוצרים (productQuery),
// ו"בחירת קטעים" מקבלת מוצר מאותה קטגוריה מסף נמוך יותר (minScoreProduct). שמות הקטגוריות = השדה Category ב-Products
const PRODUCT_CATS = [
  [/טלוויזי|טלויזי|\btv\b|televisions?|מסך|מסכים|מוניטור|monitor/iu, 'מסכים וטלוויזיות'],
  [/מחשב(ים)? נייד|לפטופ|laptop|notebook|macbook|מקבוק/iu, 'מחשבים ניידים'],
  [/סמארטפון|סמרטפון|פלאפון|אייפון|iphone|smartphone|גלקסי [sz]|galaxy [sz]|(?<!(מספר|מס['׳])\s+)(?<![א-ת])ה?טלפו(ן(?!\s+של)|נים)(?![א-ת])/iu, 'סמארטפונים'],
  [/אוזני|רמקול|מקרן קול|סאונד ?בר|headphones?|earbuds?|airpods|speakers?|soundbar/iu, 'אודיו'],
  [/גיימינג|קונסול|פלייסטיישן|playstation|ps5|נינטנדו|nintendo|xbox|אקסבוקס|gaming|consoles?/iu, 'גיימינג'],
  [/מצלמ|רחפן|cameras?|drones?/iu, 'צילום ורחפנים'],
  [/שעון|watch/iu, 'שעונים חכמים'],
  [/מקלדת|עכבר|keyboards?|mouse/iu, 'אביזרים ומקלדות'],
];
// בתוך "מסכים וטלוויזיות": האם הלקוח שאל על טלוויזיה או על מסך מחשב. "בחירת קטעים" מסננת לפי הגודל (productKind)
const TV_WORDS = /טלוויזי|טלויזי|\btv\b|televisions?/iu;
const MONITOR_WORDS = /מסך מחשב|מסכי מחשב|מוניטור|monitors?\b|מסך גיימינג|מסך לעבודה|מסך למחשב/iu;
function productKindOf(query) {
  const tv = TV_WORDS.test(query);
  const monitor = MONITOR_WORDS.test(query);
  return tv === monitor ? '' : tv ? 'tv' : 'monitor';
}
function categoriesOf(query) {
  return PRODUCT_CATS.filter(([re]) => re.test(query)).map(([, cat]) => cat);
}

return $input.all().map((item, index) => {
  let out = decide((item && item.json) || {}, index);
  // המוח עונה על הודעה אחת בכל ריצה. פריט נוסף לא נשלח לחיפוש, להזמנה או לזיכרון
  if (index > 0 && out.route !== 'reply') out = { ...out, route: 'reply', kind: 'multi', reply: t(out.lang, 'multi'), handoff: false };
  return { json: out };
});
