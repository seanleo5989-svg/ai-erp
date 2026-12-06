// WF5b · צומת Code "תשובה סופית" (Run Once for All Items). כל המסלולים נפגשים כאן לפני שהתשובה חוזרת לטלגרם או לאתר.
//   - אזהרת כרטיס אשראי נוספת בראש התשובה, אם הוסתר מספר
//   - "אין מידע" 3 פעמים ברצף באותה שיחה ← העברה לנציג (docs/rag/08-agent-boundaries.md)
//   - הצעה לנציג נשמרת להודעה הבאה, כדי ש"כן" יפתח פנייה
//   - העברה לנציג ← משימה בטבלת Tasks: Type=Service, Channel=Telegram/Store (D-19), RelatedId = הזמנה מאומתת או מזהה השיחה
// הפלט: { reply, source, handoff } לפי החוזה עם WF5 ו-WF13, ועוד task כשצריך לפתוח משימה.
// Why Code: עדכון מצב השיחה ($getWorkflowStaticData) ובניית המשימה ממסלולים שונים, במקום אחד שנבדק מקומית.
// הבדיקות המקומיות: tests/wf5-finish.test.js
const cfg = $('הגדרות').first().json || {};
const str = (v) => (v === null || v === undefined ? '' : String(v));
const num = (v, d, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : d;
};
const NOINFO_LIMIT = num(cfg.noInfoLimit, 3, 1, 10);
const now = Date.now();
// ערכי Channel בטבלת Tasks (D-19): Store | Telegram | Email | Manual
const CHANNEL = { telegram: 'Telegram', web: 'Store', test: 'Manual' };
const SECRET = /(סיסמ|password|passcode|קוד אימות|קוד חד|otp|cvv)/iu;
let guardFirst = null;
const guard = () => guardFirst || (guardFirst = $('שומר סף').first().json);

const store = $getWorkflowStaticData('global');
const sessions = store.sessions && typeof store.sessions === 'object' ? store.sessions : (store.sessions = {});

return $input.all().map((item) => {
  let j = (item && item.json) || {};
  // אחרי "מחיקת הזיכרון" הפריט הוא תשובת הצומת, לא ההודעה. חוזרים לפלט של "שומר סף"
  if (!str(j.reply) || !str(j.sessionId)) j = { ...guard(), ...(str(j.reply) ? { reply: j.reply } : {}) };
  const he = j.lang !== 'en';
  const st = sessions[j.sessionId];
  let reply = str(j.reply);
  let handoff = j.handoff === true;
  let reason = str(j.handoffReason);
  let priority = str(j.priority) || 'Normal';
  let kind = str(j.kind);

  if (st) {
    if (kind === 'noinfo') {
      st.noInfo = (st.noInfo || 0) + 1;
      if (st.noInfo >= NOINFO_LIMIT) {
        st.noInfo = 0;
        handoff = true;
        kind = 'handoff';
        reason = NOINFO_LIMIT + ' תשובות ברצף בלי מידע';
        reply = he
          ? 'גם על זה אין לי מידע מדויק, אז העברנו את השיחה לנציג אנושי ✅ נציג מהצוות יחזור אליכם בהקדם.'
          : "I don't have accurate information about this either, so we passed the chat to a human agent ✅ Someone from the team will get back to you soon.";
      }
    } else if (kind === 'answer' || kind === 'order_ok') {
      st.noInfo = 0;
    }
    if (j.offer === true && !handoff) st.offer = { reason: str(j.offerReason) || 'הלקוח ביקש נציג', at: now };
    else delete st.offer;
  }

  if (str(j.warning) && kind !== 'card') reply = str(j.warning) + '\n\n' + reply;

  let task = null;
  if (handoff) {
    // Notes: תקציר קצר בלבד (D-19). בלי תמליל, בלי מספר כרטיס (כבר מוסתר) ובלי הודעה שמזכירה סיסמה או קוד
    const said = str(j.text);
    const summary = SECRET.test(said) ? '' : said.replace(/\s+/gu, ' ').slice(0, 140);
    const verified = st && st.lastOrderId ? st.lastOrderId : '';
    const claimed = str(j.orderId) || (st && st.order && st.order.orderId) || '';
    const notes = ['סיבה: ' + (reason || 'בקשה לנציג'), 'שיחה: ' + str(j.sessionId)];
    if (summary) notes.push('הלקוח כתב: ' + summary);
    if (!verified && claimed) notes.push('מספר הזמנה שהלקוח מסר (לא אומת): ' + claimed);
    task = {
      title: 'שירות: ' + (reason || 'בקשה לנציג'),
      type: 'Service',
      channel: CHANNEL[j.channel] || 'Manual',
      priority: ['High', 'Normal', 'Low'].includes(priority) ? priority : 'Normal',
      relatedId: verified || str(j.sessionId),
      notes: notes.join('\n'),
    };
  }

  return {
    json: {
      sessionId: str(j.sessionId),
      channel: str(j.channel),
      lang: he ? 'he' : 'en',
      reply,
      source: str(j.source),
      handoff,
      kind,
      task,
    },
  };
});
