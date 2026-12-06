// WF5 · בוט שירות הלקוחות בטלגרם. תבנית ל-n8n Workflow SDK.
// הבנייה: python scripts/build_wf5.py --only wf5  ← כותב workflows/src/wf5.sdk.js (מחוץ לגיט)
// עם הקוד מ-wf5-telegram.js, מזהה ה-credential של בוט השירות ומזהה המוח (WF5B_WORKFLOW_ID).
// WF5 הוא רק הדלת: מקבל הודעה, שולח למוח (WF5b), ומחזיר את התשובה ללקוח. כל ההחלטות במוח.
// בלי חצים, בלי ... ובלי map/join: המפענח של ה-SDK מקבל רק ערכים מפורשים.
import { workflow, node, trigger, sticky, expr, ifElse } from '@n8n/workflow-sdk';

const telegramCred = { telegramApi: { id: '__N8N_TELEGRAM_SERVICE_CRED_ID__', name: 'Telegram · שירות לקוחות' } };

const telegramIn = trigger({
  type: 'n8n-nodes-base.telegramTrigger',
  version: 1.2,
  config: {
    name: 'טלגרם נכנס',
    position: [0, 300],
    parameters: { updates: ['message'], additionalFields: {} },
    credentials: telegramCred
  },
  output: [{ update_id: 900101, message: { message_id: 21, from: { id: 111222333, is_bot: false, first_name: 'בדיקה' }, chat: { id: 111222333, type: 'private' }, date: 1765040000, text: '/start' } }]
});

const checkMessage = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'בדיקת ההודעה',
    position: [240, 300],
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __TELEGRAM_CODE__ }
  },
  output: [{ chatId: '111222333', sessionId: 'tg:111222333', channel: 'telegram', text: '/start', nonText: false, isStart: true }]
});

const brain = node({
  type: 'n8n-nodes-base.executeWorkflow',
  version: 1.2,
  config: {
    name: 'מוח סוכן השירות',
    position: [480, 300],
    onError: 'continueErrorOutput',
    parameters: {
      source: 'database',
      workflowId: { __rl: true, mode: 'id', value: '__WF5B_WORKFLOW_ID__', cachedResultName: 'AI-ERP · WF5b מוח סוכן השירות' },
      workflowInputs: {
        mappingMode: 'defineBelow',
        value: {
          channel: 'telegram',
          sessionId: expr('{{ $json.sessionId }}'),
          text: expr('{{ $json.text }}')
        },
        matchingColumns: [],
        schema: [
          { id: 'channel', displayName: 'channel', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' },
          { id: 'sessionId', displayName: 'sessionId', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' },
          { id: 'text', displayName: 'text', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }
        ],
        attemptToConvertTypes: false,
        convertFieldsToString: true
      },
      mode: 'each',
      options: { waitForSubWorkflow: true }
    }
  },
  output: [{ reply: 'שלום! אני העוזר הדיגיטלי של Shon Electronics ⚡ במה אפשר לעזור?', source: '', handoff: false, kind: 'start', sessionId: 'tg:111222333' }]
});

const isMenu = ifElse({
  version: 2.2,
  config: {
    name: 'להציג תפריט?',
    position: [720, 200],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        combinator: 'and',
        conditions: [{ leftValue: expr("{{ $('בדיקת ההודעה').item.json.isStart }}"), rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }]
      },
      options: {}
    }
  }
});

const sendMenu = node({
  type: 'n8n-nodes-base.telegram',
  version: 1.2,
  config: {
    name: 'שליחת תשובה עם תפריט',
    position: [980, 100],
    parameters: {
      resource: 'message',
      operation: 'sendMessage',
      chatId: expr("{{ $('בדיקת ההודעה').item.json.chatId }}"),
      text: expr("{{ String($json.reply || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }}"),
      replyMarkup: 'replyKeyboard',
      replyKeyboard: {
        rows: [
          { row: { buttons: [{ text: '📦 ההזמנה שלי' }, { text: '🚚 משלוחים' }] } },
          { row: { buttons: [{ text: '↩️ החזרות' }, { text: '🛡️ אחריות' }] } },
          { row: { buttons: [{ text: '💳 תשלום' }, { text: '🙋 נציג' }] } }
        ]
      },
      replyKeyboardOptions: { resize_keyboard: true },
      additionalFields: { appendAttribution: false, parse_mode: 'HTML', disable_web_page_preview: true }
    },
    credentials: telegramCred,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 2000
  },
  output: [{ ok: true, result: { message_id: 22, chat: { id: 111222333, type: 'private' }, text: 'שלום!' } }]
});

const sendReply = node({
  type: 'n8n-nodes-base.telegram',
  version: 1.2,
  config: {
    name: 'שליחת תשובה',
    position: [980, 300],
    parameters: {
      resource: 'message',
      operation: 'sendMessage',
      chatId: expr("{{ $('בדיקת ההודעה').item.json.chatId }}"),
      text: expr("{{ String($json.reply || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }}"),
      replyMarkup: 'none',
      additionalFields: { appendAttribution: false, parse_mode: 'HTML', disable_web_page_preview: true }
    },
    credentials: telegramCred,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 2000
  },
  output: [{ ok: true, result: { message_id: 23, chat: { id: 111222333, type: 'private' }, text: 'תשובה' } }]
});

const sendSorry = node({
  type: 'n8n-nodes-base.telegram',
  version: 1.2,
  config: {
    name: 'הודעת תקלה ללקוח',
    position: [720, 520],
    parameters: {
      resource: 'message',
      operation: 'sendMessage',
      chatId: expr("{{ $('בדיקת ההודעה').item.json.chatId }}"),
      text: 'יש תקלה זמנית אצלנו. אפשר לנסות שוב בעוד כמה דקות, או לכתוב /human לנציג.',
      replyMarkup: 'none',
      additionalFields: { appendAttribution: false }
    },
    credentials: telegramCred,
    onError: 'continueRegularOutput'
  },
  output: [{ ok: true, result: { message_id: 24, chat: { id: 111222333, type: 'private' }, text: 'יש תקלה זמנית אצלנו.' } }]
});

const stopWithError = node({
  type: 'n8n-nodes-base.stopAndError',
  version: 1,
  config: {
    name: 'רישום התקלה',
    position: [980, 520],
    parameters: { errorType: 'errorMessage', errorMessage: 'WF5: המוח (WF5b) לא החזיר תשובה. הלקוח קיבל הודעת תקלה.' }
  }
});

const noteMain = sticky('## WF5 · בוט שירות הלקוחות בטלגרם\nהדלת של טלגרם בלבד. כל ההחלטות (מדיניות, הזמנות, נציג, הגבלות) במוח: **WF5b**.\nרק שיחה פרטית. קבוצה, ערוץ או בוט אחר ← אין תשובה. תמונה או קול ← המוח עונה "רק טקסט".\nמזהה השיחה: tg:<chat id>. לכל לקוח זיכרון משלו (10 הודעות).\n**מצב:** לא מפורסם. נבדק בנתונים מוצמדים, בלי שליחה אמיתית. ההסבר המלא: docs/service-bot.md', [telegramIn, checkMessage], { color: 4 });
const noteSend = sticky('### תשובה ללקוח\n/start, /menu או /help ← התשובה עם כפתורי התפריט. כל השאר ← תשובה רגילה (התפריט נשאר פתוח בטלגרם).\nהטקסט מנוקה מתווי HTML לפני שליחה.', [isMenu, sendMenu, sendReply], { color: 5 });
const noteError = sticky('### ❗ המוח נכשל\nהלקוח מקבל הודעת תקלה קצרה, וההרצה נעצרת עם שגיאה כדי שה-Error workflow ירשום אותה.', [sendSorry, stopWithError], { color: 3 });

export default workflow('ai-erp-wf5', 'AI-ERP · WF5 בוט שירות לקוחות בטלגרם (דלת למוח WF5b)')
  .add(telegramIn)
  .to(checkMessage)
  .to(brain)
  .to(isMenu
    .onTrue(sendMenu)
    .onFalse(sendReply))
  .add(brain.onError(sendSorry))
  .add(sendSorry)
  .to(stopWithError)
  .add(noteMain)
  .add(noteSend)
  .add(noteError);
