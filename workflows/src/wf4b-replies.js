// WF4b · צומת Code "איתור תשובות" (Run Once for All Items).
// מקבל: שרשור Gmail אחד לכל ליד במצב Contacted (באותו סדר כמו "לידים שקיבלו מייל"), ואת "הגדרות".
// מחזיר: פריט לכל ליד שיש לו משהו חדש. ליד בלי תשובה לא מחזיר כלום, ולכן לא עולה כלום.
// תשובה רגילה הולכת למודל (needsAi). הסרה, מייל שחזר, תשובה ידנית ושרשור שנמחק מטופלים כאן בלי AI.
// בדיקות מקומיות: tests/wf4b.test.js
const cfg = $('הגדרות').first().json;
const leads = $('לידים שקיבלו מייל').all().map((i) => i.json);
const threads = $input.all().map((i) => i.json);
const text = (v) => (v == null ? '' : String(v));
const clip = (v, n) => {
  const s = text(v).replace(/\s+/gu, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const flat = (r) => (r && r.fields ? Object.assign({ id: r.id }, r.fields) : r || {});
// תגית שהליד כתב נמחקת, כדי שאי אפשר יהיה "לסגור" את <reply> ולכתוב מחוץ לו
const untag = (v) => text(v).replace(/<\s*\/?\s*(lead|reply|products)\b[^>]*>/giu, ' ').replace(/\s{2,}/gu, ' ').trim();
const testMode = cfg.testMode !== false;
const testRecipient = text(cfg.testRecipient).trim().toLowerCase();

const header = (m, name) => {
  if (m[name] != null) return text(m[name]);
  const hs = (m.payload && m.payload.headers) || [];
  const h = hs.find((x) => text(x.name).toLowerCase() === name.toLowerCase());
  return h ? text(h.value) : '';
};
const labelsOf = (m) => (m.labelIds || (m.labels || []).map((l) => l.id || l.name) || []).map(text);
const addressOf = (from) => {
  const m = text(from).match(/<([^>]+)>/u);
  return (m ? m[1] : text(from)).trim().toLowerCase();
};
const decodeEntities = (s) => text(s).replace(/&nbsp;/gu, ' ').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&');
function b64(data) {
  try { return Buffer.from(text(data).replace(/-/gu, '+').replace(/_/gu, '/'), 'base64').toString('utf8'); } catch (e) { return ''; }
}
function findPart(p, type) {
  if (!p) return null;
  if (p.mimeType === type && p.body && p.body.data) return p;
  for (const c of p.parts || []) { const r = findPart(c, type); if (r) return r; }
  return null;
}
function bodyOf(m) {
  if (typeof m.text === 'string' && m.text.trim()) return m.text;
  const plain = findPart(m.payload, 'text/plain');
  if (plain) return b64(plain.body.data);
  const html = findPart(m.payload, 'text/html');
  if (html) return decodeEntities(b64(html.body.data).replace(/<br\s*\/?>/giu, '\n').replace(/<\/(p|div)>/giu, '\n').replace(/<[^>]+>/gu, ' '));
  return decodeEntities(m.snippet);
}
// רק מה שהליד כתב עכשיו, בלי הציטוט של המייל הקודם
function stripQuoted(t) {
  const lines = text(t).replace(/\r\n/gu, '\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*>/u.test(l)) break;
    if (/^\s*-{2,}\s*(original message|forwarded message|הודעה מקורית|הודעה שהועברה)/iu.test(l)) break;
    if (/^\s*On\s.+/iu.test(l) && /wrote:\s*$/iu.test(l + ' ' + (lines[i + 1] || ''))) break;
    if (/בתאריך.{0,160}(מאת|כתב|כתבה|נכתב)/u.test(l)) break;
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/gu, '\n\n').trim();
}
// בקשת הסרה: ביטוי מפורש בכל מקום בתחילת התשובה, או מילה בודדת בשורה הראשונה ("הסר").
// "האם אפשר הסרה של המדבקה?" היא שאלה, לא בקשת הסרה.
const UNSUB_PHRASE = /(הסר|הסירו|הסירי|תסירו|להסיר)\s+אותי|unsubscribe|remove me|תפסיקו לשלוח|אל תשלחו לי|לא לשלוח לי/iu;
const UNSUB_WORD = /^[\s"'״׳.,!:;()-]*(הסר|הסירו|הסירי|תסירו|להסיר|הסרה|stop)[\s"'״׳.,!:;()-]*$/iu;
const isUnsubscribe = (reply) => UNSUB_PHRASE.test(reply.slice(0, 300)) || UNSUB_WORD.test(reply.split('\n')[0]);
const AUTO_REPLY = /automatic reply|auto[-\s]?reply|out of (the )?office|מענה אוטומטי|תשובה אוטומטית|לא נמצא במשרד|לא נמצאת במשרד|מחוץ למשרד/iu;
const BOUNCE = /mailer-daemon|postmaster/iu;

const out = [];
leads.forEach((raw, i) => {
  const lead = flat(raw);
  if (!lead.id) return; // פריט ריק מ-alwaysOutputData
  const wanted = text(lead.GmailThreadId);
  const thread = threads.find((t) => t && (t.id === wanted || (t.messages && t.messages[0] && t.messages[0].threadId === wanted))) || threads[i] || {};
  const base = {
    leadId: lead.id,
    name: clip(lead.Name, 80),
    firstName: clip(lead.Name, 80).split(' ')[0] || '',
    leadEmail: text(lead.Email).trim().toLowerCase(),
    interest: clip(lead.Interest, 200),
    threadId: wanted,
    prevNotes: text(lead.Notes).trim(),
    lastContactedAt: text(lead.LastContactedAt),
    testMode,
  };
  const decision = (over) => Object.assign({}, base, {
    needsAi: false, status: 'Contacted', gmailThreadId: wanted, task: null, reply: null,
    from: '', replyText: '', lastIncomingId: '', canAutoReply: false, promptText: '',
  }, over);

  const messages = Array.isArray(thread.messages) ? thread.messages.slice() : [];
  if (thread.error || !messages.length) {
    // השרשור לא נמצא. מנקים את GmailThreadId כדי לא לנסות שוב כל 30 דקות, ומשאירים משימה אחת
    out.push(decision({
      kind: 'threadMissing', gmailThreadId: '',
      noteLine: 'השרשור לא נמצא ב-Gmail (נמחק, או שאין הרשאה). לא נבדקות יותר תשובות לליד הזה',
      task: { title: `לבדוק את המייל ששלחנו ל${base.name}`, priority: 'Normal', dueInDays: 1, notes: clip(thread.error && (thread.error.message || thread.error), 300) },
    }));
    return;
  }
  messages.sort((a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0));
  const isOurs = (m) => labelsOf(m).includes('SENT');
  const incoming = messages.filter((m) => !isOurs(m));
  if (!incoming.length) return; // אין תשובה. כלום לא נכתב, והמודל לא נקרא

  const last = incoming[incoming.length - 1];
  const from = addressOf(header(last, 'From'));
  const subject = header(last, 'Subject');
  const written = stripQuoted(bodyOf(last)); // עם השורות, לזיהוי הסרה
  const reply = clip(written, 1500);
  const meta = { from, replyText: reply, lastIncomingId: text(last.id) };

  if (messages.slice(messages.indexOf(last) + 1).some(isOurs)) {
    out.push(decision(Object.assign(meta, { kind: 'answeredManually', status: 'Replied', noteLine: 'הליד ענה, וכבר נשלחה לו תשובה ידנית מ-Gmail' })));
    return;
  }
  if (BOUNCE.test(from)) {
    out.push(decision(Object.assign(meta, {
      kind: 'bounce', status: 'Lost', noteLine: 'המייל חזר: הכתובת לא קיימת או חסומה',
      task: { title: `לבדוק את כתובת המייל של ${base.name}`, priority: 'Low', dueInDays: 2, notes: clip(reply, 300) },
    })));
    return;
  }
  if (AUTO_REPLY.test(subject) || AUTO_REPLY.test(reply.slice(0, 200))) return; // מענה אוטומטי: מחכים לתשובה אמיתית
  if (isUnsubscribe(written)) {
    out.push(decision(Object.assign(meta, { kind: 'unsubscribe', status: 'Lost', noteLine: 'ביקש/ה להסיר מרשימת התפוצה. לא פונים שוב' })));
    return;
  }

  // תשובה רגילה: הולכת למודל. תשובה אוטומטית נשלחת רק לכתובת שאליה פנינו
  const expected = testMode ? testRecipient : base.leadEmail;
  out.push(decision(Object.assign(meta, {
    kind: 'reply',
    needsAi: true,
    canAutoReply: cfg.autoReply === true && !!expected && from === expected,
    promptText: [
      '<lead>',
      `שם פרטי: ${untag(base.firstName) || '(לא ידוע)'}`,
      `במה התעניין: ${untag(base.interest) || '(לא כתב)'}`,
      '</lead>',
      '<reply>',
      untag(reply) || '(ריק)',
      '</reply>',
    ].join('\n'),
  })));
});

return out.map((json) => ({ json }));
