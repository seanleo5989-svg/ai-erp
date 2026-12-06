// WF5 · צומת Code "בדיקת ההודעה" (Run Once for All Items). הדלת של טלגרם אל המוח (WF5b).
//   - רק שיחה פרטית עם הבוט. בקבוצה או בערוץ הבוט לא עונה בכלל
//   - הודעה מבוט אחר ← מתעלמים
//   - תמונה, קול, מדבקה או קובץ ← נשלח למוח כטקסט ריק, והמוח עונה "כרגע אפשר לכתוב לנו רק בטקסט"
//   - מזהה השיחה למוח ולזיכרון: tg:<chat id>. כל לקוח עם זיכרון משלו
// Why Code: סינון סוג השיחה, השולח וסוג ההודעה, ובניית מזהה השיחה, בצומת אחד שנבדק מקומית.
// הבדיקות המקומיות: tests/wf5-telegram.test.js
const MAX_RAW = 4000; // הגבול האמיתי (1,000 תווים) נאכף במוח, עם הודעה ללקוח
const out = [];
for (const item of $input.all()) {
  const u = (item && item.json) || {};
  const m = u.message;
  if (!m || !m.chat || m.chat.id === undefined || m.chat.id === null) continue;
  if (m.chat.type !== 'private') continue;
  if (m.from && m.from.is_bot) continue;
  const chatId = String(m.chat.id);
  if (!/^-?\d{1,20}$/u.test(chatId)) continue;
  const hasText = typeof m.text === 'string';
  const text = hasText ? m.text.slice(0, MAX_RAW) : '';
  out.push({
    json: {
      chatId,
      sessionId: 'tg:' + chatId,
      channel: 'telegram',
      text,
      nonText: !hasText,
      isStart: /^\/(start|menu|help)(@\w+)?(\s|$)/iu.test(text.trim()),
    },
  });
}
return out;
