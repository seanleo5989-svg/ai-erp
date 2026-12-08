// WF10 · אישור מנהל לפניית שירות (Human-in-the-loop עם timeout). תבנית ל-n8n Workflow SDK.
// WF5b (המוח של בוט השירות) קורא לו בלי לחכות, אחרי שפתח משימה לנציג. הלקוח כבר קיבל "העברתי לנציג".
// בוט המנהל שולח לבעלים הודעה עם כפתור "לענות ללקוח" (טופס של n8n). תשובה ← ללקוח בבוט השירות ← המשימה Done.
// אין תשובה בזמן ← "נציג יחזור אליכם בשעות הפעילות" ← המשימה Open בעדיפות High. שיחה מהאתר: רק המשימה מתעדכנת.
// הבנייה: python scripts/build_wf10.py ← workflows/src/wf10.sdk.js (מחוץ לגיט). ownerChatId לא נכנס לכאן: מדביקים אותו ב"הגדרות".
import { workflow, node, trigger, sticky, expr, ifElse } from '@n8n/workflow-sdk';

const airtableCred = { airtableOAuth2Api: { id: '__N8N_AIRTABLE_CRED_ID__', name: 'Airtable account' } };
const managerBot = { telegramApi: { id: '__N8N_TELEGRAM_MANAGER_CRED_ID__', name: 'Telegram · מנהל' } };
const serviceBot = { telegramApi: { id: '__N8N_TELEGRAM_SERVICE_CRED_ID__', name: 'Telegram · שירות לקוחות' } };
const atBase = { __rl: true, mode: 'id', value: '__AT_BASE_ID__', cachedResultName: 'AI-ERP' };

const SAMPLE = { sessionId: 'tg:111222333', channel: 'telegram', taskRecordId: 'recTASK000000001', taskTitle: 'שירות: בקשה לנציג', taskNotes: 'סיבה: בקשה לנציג\nשיחה: tg:111222333\nהלקוח כתב: המסך הגיע שבור, מה עושים?', taskPriority: 'Normal', lang: 'he' };

const callIn = trigger({
  type: 'n8n-nodes-base.executeWorkflowTrigger',
  version: 1.1,
  config: {
    name: 'פנייה שהועברה לנציג',
    position: [0, 300],
    parameters: {
      inputSource: 'workflowInputs',
      workflowInputs: { values: [
        { name: 'sessionId', type: 'string' }, { name: 'channel', type: 'string' }, { name: 'taskRecordId', type: 'string' },
        { name: 'taskTitle', type: 'string' }, { name: 'taskNotes', type: 'string' }, { name: 'taskPriority', type: 'string' }, { name: 'lang', type: 'string' }
      ] }
    }
  },
  output: [SAMPLE]
});

const settings = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'הגדרות',
    position: [220, 300],
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
          { id: 'wf10-owner', name: 'ownerChatId', value: '', type: 'string' },
          { id: 'wf10-wait', name: 'waitMinutes', value: 15, type: 'number' }
        ]
      },
      options: {}
    }
  },
  output: [{ ownerChatId: '100200300', waitMinutes: 15 }]
});

const prepare = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'הכנת ההודעה למנהל', position: [440, 300], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __PREPARE_CODE__ } },
  output: [{ ownerChatId: '100200300', waitMinutes: 15, channel: 'telegram', customerChatId: '111222333', sessionId: 'tg:111222333', taskRecordId: 'recTASK000000001', taskNotes: SAMPLE.taskNotes, taskPriority: 'Normal', lang: 'he', question: 'המסך הגיע שבור, מה עושים?', message: '🙋 פנייה לנציג מבוט השירות בטלגרם' }]
});

const askOwner = node({
  type: 'n8n-nodes-base.telegram',
  version: 1.2,
  config: {
    name: 'שאלה למנהל וחיכוי לתשובה',
    position: [660, 300],
    parameters: {
      resource: 'message',
      operation: 'sendAndWait',
      chatId: expr('{{ $json.ownerChatId }}'),
      message: expr('{{ $json.message }}'),
      responseType: 'freeText',
      options: {
        limitWaitTime: { values: { limitType: 'afterTimeInterval', resumeAmount: expr('{{ $json.waitMinutes }}'), resumeUnit: 'minutes' } },
        appendAttribution: false,
        messageButtonLabel: 'לענות ללקוח',
        responseFormTitle: 'תשובה ללקוח',
        responseFormDescription: 'התשובה תישלח ללקוח בבוט השירות (רק בשיחה מטלגרם), ותישמר במשימה. עד 1,000 תווים, בלי מספרי כרטיס.',
        responseFormButtonLabel: 'שליחה'
      }
    },
    credentials: managerBot
  },
  output: [{ data: { text: 'שלום, נשלח מסך חלופי מחר.', respondedAt: '2026-12-08T08:30:00.000Z' } }]
});

const check = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'בדיקת התשובה', position: [880, 300], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __ANSWER_CODE__ } },
  output: [{ outcome: 'answered', reason: '', sendToCustomer: true, customerChatId: '111222333', customerText: 'תשובה מנציג של Shon Electronics:\n\nשלום, נשלח מסך חלופי מחר.', taskRecordId: 'recTASK000000001', task: { Status: 'Done', Priority: 'Normal', Notes: 'סיבה: בקשה לנציג' } }]
});

const inTelegram = ifElse({
  version: 2.2,
  config: {
    name: 'לשלוח ללקוח בטלגרם?',
    position: [1100, 300],
    parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, combinator: 'and', conditions: [{ leftValue: expr('{{ $json.sendToCustomer }}'), rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} }
  }
});

const toCustomer = node({
  type: 'n8n-nodes-base.telegram',
  version: 1.2,
  config: {
    name: 'הודעה ללקוח בבוט השירות',
    position: [1320, 180],
    parameters: {
      resource: 'message',
      operation: 'sendMessage',
      chatId: expr('{{ $json.customerChatId }}'),
      text: expr('{{ $json.customerText }}'),
      replyMarkup: 'none',
      additionalFields: { appendAttribution: false, parse_mode: 'HTML', disable_web_page_preview: true }
    },
    credentials: serviceBot,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 2000,
    onError: 'continueRegularOutput'
  },
  output: [{ ok: true, result: { message_id: 40, chat: { id: 111222333, type: 'private' } } }]
});

const updateTask = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'עדכון המשימה',
    position: [1540, 300],
    parameters: {
      resource: 'record',
      operation: 'update',
      authentication: 'airtableOAuth2Api',
      base: atBase,
      table: { __rl: true, mode: 'id', value: '__AT_TABLE_TASKS__', cachedResultName: 'Tasks' },
      columns: {
        mappingMode: 'defineBelow',
        value: {
          id: expr("{{ $('בדיקת התשובה').item.json.taskRecordId }}"),
          Status: expr("{{ $('בדיקת התשובה').item.json.task.Status }}"),
          Priority: expr("{{ $('בדיקת התשובה').item.json.task.Priority }}"),
          Notes: expr("{{ $('בדיקת התשובה').item.json.task.Notes }}")
        },
        matchingColumns: ['id'],
        schema: [
          { id: 'id', displayName: 'id', required: false, defaultMatch: true, display: true, type: 'string', readOnly: true, removed: false },
          { id: 'Status', displayName: 'Status', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'Priority', displayName: 'Priority', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'Notes', displayName: 'Notes', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true }
        ]
      },
      options: { typecast: true }
    },
    credentials: airtableCred,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 2000
  },
  output: [{ id: 'recTASK000000001', fields: { Status: 'Done' } }]
});

const noteMain = sticky('## WF10 · אישור מנהל לפניית שירות\nHuman-in-the-loop עם timeout. **WF5b** קורא לו בלי לחכות, אחרי "פתיחת משימה לנציג".\nבוט המנהל שולח לבעלים בלבד (ownerChatId ב"הגדרות") את הסיבה, מה הלקוח כתב (בלי מייל, טלפון ומספרים ארוכים) ומספר המשימה, עם כפתור **"לענות ללקוח"** שפותח טופס.\n**לא מפרסמים** בלי אישור שון. החוקים: docs/service-bot.md · D-24 · הבדיקות: tests/wf10.test.js', [callIn, settings, prepare], { color: 4 });
const noteWait = sticky('### המתנה עד waitMinutes (15)\nתשובה ← "בדיקת התשובה": לא ריקה, עד 1,000 תווים, בלי 13–19 ספרות ברצף.\nאין תשובה ← timeout: "נציג יחזור אליכם בשעות הפעילות" (docs/rag/07-hours-contact.md), המשימה Open ו-High.\nמי שמחזיק את הקישור לטופס יכול לענות. הקישור נשלח רק לצ\'אט הנעול של הבעלים.', [askOwner, check], { color: 5 });
const noteEnd = sticky('### שליחה ועדכון\nרק שיחה מטלגרם (tg:) מקבלת הודעה, דרך בוט השירות. שיחה מהאתר: התשובה נשמרת רק במשימה.\nהמשימה ב-Tasks: Done עם התשובה, או Open בעדיפות High. ה-Notes הקודמות נשמרות.', [inTelegram, toCustomer, updateTask], { color: 3 });

export default workflow('ai-erp-wf10', 'AI-ERP · WF10 אישור מנהל לפניית שירות (Human-in-the-loop)')
  .add(callIn)
  .to(settings)
  .to(prepare)
  .to(askOwner)
  .to(check)
  .to(inTelegram
    .onTrue(toCustomer.to(updateTask))
    .onFalse(updateTask))
  .add(noteMain)
  .add(noteWait)
  .add(noteEnd);
