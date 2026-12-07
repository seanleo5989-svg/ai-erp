// WF9 · צומת Code "שומר ונתב" (Run Once for All Items).
// הנעילה של בוט המנהל, לפני כל דבר אחר. רק אחריה מחליטים מה עונים.
//   - אין ownerChatId ב"הגדרות": מצב הגדרה. עונים רק עם ה-Chat ID של השולח, בלי שום נתון עסקי.
//   - יש ownerChatId והשולח אחר: לא עונים בכלל, והבוט לא מסגיר שהוא קיים. נשאר רק רישום בהרצה.
//   - הבעלים: פקודה (/today…), כפתור מהתפריט, או טקסט חופשי שהולך לסיווג ב-AI.
//   - הדוח היומי (טריגר תזמון): רק כשיש ownerChatId.
//   - זיכרון קצר (B3, R38): 8 ההודעות האחרונות של הבעלים בצ'אט הזה (ב-6 השעות האחרונות), כל אחת עם הדוח שניתן.
//     נשמר ב-Static Data של ה-workflow לפי Chat ID, ונשלח למודל רק כהקשר לסיווג. /forget או "שכח" מוחקים אותו.
//     המספרים לא נשמרים ולא עוברים למודל: הם תמיד מחושבים מחדש ב"חישוב הדוח".
// Why Code: נעילה, זיהוי פקודות וכפתורים, חיתוך ל-500 תווים וניקוי תגיות בצומת אחד שנבדק מקומית.
// הבדיקות המקומיות: tests/wf9-guard.test.js
const cfg = $('הגדרות').first().json;
const input = ($input.first() || { json: {} }).json || {};
const text = (v) => (v === null || v === undefined ? '' : String(v));
const esc = (v) => text(v).replace(/[&<>]/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const MAX_IN = 500;
const owner = text(cfg.ownerChatId).trim();

const COMMANDS = [
  ['today', 'סיכום היום'],
  ['revenue', 'הכנסות החודש'],
  ['open', 'חשבוניות מס שלא שולמו'],
  ['debts', 'חובות לפי לקוח'],
  ['leads', 'לידים לפי סטטוס'],
  ['tasks', 'משימות פתוחות'],
  ['errors', 'שגיאות פתוחות'],
  ['orders', 'הזמנות שעוד לא נשלחו'],
];
const IS_COMMAND = new Set(COMMANDS.map(([c]) => c));
const MENU_LIST = COMMANDS.map(([c, d]) => `/${c} · ${d}`).join('\n');
const MENU_TEXT = '<b>בוט המנהל · Shon Electronics</b>\nבוחרים כפתור בתפריט, או כותבים שאלה במילים, למשל: כמה הכנסות היו החודש?\n\n' + MENU_LIST
  + '\n\n/forget · מחיקת השיחה מהזיכרון של הבוט';
const UNKNOWN_TEXT = 'לא הבנתי. אפשר לבחור מהתפריט:\n\n' + MENU_LIST;

// הכפתורים בתפריט שולחים את הטקסט שלהם. מזהים אותם (ומילים קצרות דומות) בלי לפנות למודל.
const norm = (s) => text(s).normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/gu, ' ').trim();
const WORDS = {
  'היום': 'today', 'סיכום': 'today', 'סיכום היום': 'today',
  'הכנסות': 'revenue',
  'פתוחות': 'open', 'חשבוניות פתוחות': 'open',
  'חובות': 'debts',
  'לידים': 'leads',
  'משימות': 'tasks',
  'שגיאות': 'errors',
  'הזמנות': 'orders',
  'תפריט': 'menu', 'עזרה': 'menu',
  'שכח': 'forget', 'תשכח': 'forget',
};

// הטקסט של המנהל נכנס למודל בתוך <msg>, והשיחה הקודמת בתוך <history>. תגית שהוא כתב בעצמו לא יכולה לסגור אותן.
const untag = (v) => text(v)
  .replace(/<\s*\/?\s*(?:msg|history)\b[^>]*>/giu, ' ')
  .replace(/&lt;\s*\/?\s*(?:msg|history)\b.*?&gt;/giu, ' ')
  .replace(/\s{2,}/gu, ' ')
  .trim();

// זיכרון קצר לפי Chat ID. Static Data נשמר רק בהרצות אמיתיות (לא בהרצת בדיקה ידנית)
const MEMORY_MAX = 8;
const MEMORY_TTL_MS = 6 * 60 * 60 * 1000;
const MEMORY_TEXT = 200;
const store = typeof $getWorkflowStaticData === 'function' ? $getWorkflowStaticData('global') : {};
const nowMs = Date.now();
function memoryOf(id) {
  const all = store.wf9Memory && typeof store.wf9Memory === 'object' ? store.wf9Memory : {};
  const list = Array.isArray(all[id]) ? all[id] : [];
  return list.filter((e) => e && typeof e.t === 'string' && nowMs - Number(e.at) < MEMORY_TTL_MS).slice(-MEMORY_MAX);
}
function remember(id, t, command) {
  if (!store.wf9Memory || typeof store.wf9Memory !== 'object') store.wf9Memory = {};
  const list = memoryOf(id);
  list.push({ t: Array.from(untag(t)).slice(0, MEMORY_TEXT).join(''), c: text(command), at: nowMs });
  store.wf9Memory[id] = list.slice(-MEMORY_MAX);
}
function forget(id) {
  if (store.wf9Memory && typeof store.wf9Memory === 'object') delete store.wf9Memory[id];
}

const msg = input.message || input.edited_message || null;
const fromTelegram = msg !== null || input.update_id !== undefined;
const out = (o) => [{
  json: {
    route: 'drop', mode: '', source: fromTelegram ? 'telegram' : 'schedule',
    chatId: '', command: null, replyText: '', promptText: '',
    menuText: MENU_TEXT, fallbackText: UNKNOWN_TEXT, note: '', ...o,
  },
}];

// 1. הדוח היומי מהתזמון
if (!fromTelegram) {
  if (!owner) return out({ mode: 'setup', note: 'הדוח היומי דולג: עוד אין ownerChatId בהגדרות.' });
  return out({ route: 'report', mode: 'owner', chatId: owner, command: 'today', note: 'דוח יומי מתוזמן' });
}

const chatId = msg && msg.chat && msg.chat.id !== undefined && msg.chat.id !== null ? text(msg.chat.id) : '';
if (!chatId) return out({ note: 'עדכון מטלגרם בלי צ\'אט. אין למי לענות.' });

// 2. מצב הגדרה: רק ה-Chat ID, בלי שום נתון עסקי
if (!owner) {
  return out({
    route: 'setup', mode: 'setup', chatId,
    replyText: `ה-Chat ID שלך: <code>${esc(chatId)}</code>. מדביקים אותו ב'הגדרות' של WF9.`,
    note: 'מצב הגדרה: נשלח רק ה-Chat ID',
  });
}

// 3. מישהו אחר: שקט מוחלט. נשאר רק רישום בהרצה
if (chatId !== owner) {
  const who = msg.from && msg.from.username ? ', @' + text(msg.from.username).slice(0, 40) : '';
  return out({ mode: 'stranger', chatId, note: `הודעה מצ'אט לא מורשה (${chatId}${who}). לא נענתה.` });
}

// 4. הבעלים
const base = { mode: 'owner', chatId };
const clipped = Array.from(text(msg.text !== undefined ? msg.text : msg.caption)).slice(0, MAX_IN).join('');
const t = clipped.trim();
if (!t) return out({ ...base, route: 'reply', replyText: UNKNOWN_TEXT, note: 'הודעה בלי טקסט' });

const FORGOT_TEXT = 'מחקתי את השיחה הקודמת מהזיכרון שלי. הדוחות עצמם לא השתנו.';
const report = (c) => { remember(chatId, t, c); return out({ ...base, route: 'report', command: c }); };

const slash = t.match(/^\/([A-Za-z_]+)(?:@\w+)?(?:\s|$)/u);
if (slash) {
  const c = slash[1].toLowerCase();
  if (IS_COMMAND.has(c)) return report(c);
  if (c === 'forget') { forget(chatId); return out({ ...base, route: 'reply', replyText: FORGOT_TEXT, note: 'הזיכרון נמחק' }); }
  if (c === 'start' || c === 'help' || c === 'menu') return out({ ...base, route: 'reply', replyText: MENU_TEXT });
  return out({ ...base, route: 'reply', replyText: UNKNOWN_TEXT, note: 'פקודה לא מוכרת' });
}

const word = WORDS[norm(t)];
if (word === 'menu') return out({ ...base, route: 'reply', replyText: MENU_TEXT });
if (word === 'forget') { forget(chatId); return out({ ...base, route: 'reply', replyText: FORGOT_TEXT, note: 'הזיכרון נמחק' }); }
if (word) return report(word);

const safe = untag(t);
if (!safe) return out({ ...base, route: 'reply', replyText: UNKNOWN_TEXT, note: 'נשארו רק תגיות' });
// השיחה הקודמת (רק טקסט ההודעות והדוח שניתן, בלי מספרים) עוזרת למודל להבין המשך קצר כמו "ומי מהם הכי ותיק?"
const past = memoryOf(chatId);
const history = past.length
  ? 'השיחה הקודמת, מהישנה לחדשה (הודעה ← הדוח שניתן). להקשר בלבד:\n<history>\n'
    + past.map((e) => `- ${untag(e.t)} ← ${e.c || 'unknown'}`).join('\n') + '\n</history>\n\n'
  : '';
return out({ ...base, route: 'ai', memText: safe, historyCount: past.length, promptText: `${history}ההודעה של המנהל:\n<msg>\n${safe}\n</msg>` });
