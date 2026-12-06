// WF6 · העלאת מסמכי המדיניות ל-Qdrant. תבנית ל-n8n Workflow SDK.
// הבנייה: python scripts/build_wf6.py  ← כותב workflows/src/wf6.sdk.js (מחוץ לגיט) עם הקוד מ-wf6-chunks.js ומזהי ה-credentials המקומיים.
import { workflow, node, trigger, sticky, expr, embeddings, documentLoader, textSplitter } from '@n8n/workflow-sdk';

const qdrantCred = { qdrantApi: { id: '__N8N_QDRANT_CRED_ID__', name: 'AI-ERP Qdrant' } };
const openAiCred = { openAiApi: { id: '__N8N_OPENAI_CRED_ID__', name: 'OpenAI account' } };

const uploadForm = trigger({
  type: 'n8n-nodes-base.formTrigger',
  version: 2.6,
  config: {
    name: 'טופס העלאת המדיניות',
    position: [0, 0],
    parameters: {
      authentication: 'none',
      formTitle: 'AI-ERP · העלאת מסמכי המדיניות ל-Qdrant',
      formDescription: 'בוחרים את כל קובצי ה-Markdown מהתיקייה docs/rag (01 עד 11). README מדולג. כל מסמך שעולה מחליף בבוט את הגרסה הקודמת שלו.',
      formFields: {
        values: [
          { fieldLabel: 'מסמכי המדיניות (.md)', fieldName: 'docs', fieldType: 'file', multipleFiles: true, acceptFileTypes: '.md', requiredField: true }
        ]
      },
      responseMode: 'lastNode',
      options: {
        appendAttribution: false,
        buttonLabel: 'העלאה ל-Qdrant',
        path: 'ai-erp-wf6-policies',
        ignoreBots: true,
        respondWithOptions: { values: { respondWith: 'text', formSubmittedText: 'ההעלאה הסתיימה. הסיכום מופיע ב-n8n, בהרצה האחרונה של WF6.' } }
      }
    }
  },
  output: [{ submittedAt: '2026-12-05T22:00:00.000+02:00', formMode: 'test' }]
});

const settings = node({
  type: 'n8n-nodes-base.set',
  version: 3.5,
  config: {
    name: 'הגדרות',
    position: [220, 0],
    parameters: {
      mode: 'manual',
      includeOtherFields: true,
      include: 'all',
      assignments: {
        assignments: [
          { id: 'wf6-qdrant-url', name: 'qdrantUrl', value: '__QDRANT_URL__', type: 'string' }
        ]
      },
      options: { stripBinary: false }
    }
  },
  output: [{ qdrantUrl: 'https://xxxx.cloud.qdrant.io:6333' }]
});

const chunker = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'חלוקה לקטעים',
    position: [440, 0],
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CHUNKS_CODE__ }
  },
  output: [{ docId: 'POL-SHIPPING', title: 'משלוחים', heading: 'משלוחים: משלוח חינם', section: 1, updated: '2026-12-05', file: '01-shipping.md', runId: '1', uploadedAt: '2026-12-05T20:00:00.000Z', qdrantUrl: 'https://xxxx.cloud.qdrant.io:6333', text: 'משלוחים: משלוח חינם\n...' }]
});

const embedder = embeddings({
  type: '@n8n/n8n-nodes-langchain.embeddingsOpenAi',
  version: 1.2,
  config: {
    name: 'Embeddings (OpenAI)',
    position: [600, 240],
    parameters: { model: 'text-embedding-3-small', options: { dimensions: 1536 } },
    credentials: openAiCred
  }
});

const splitter = textSplitter({
  type: '@n8n/n8n-nodes-langchain.textSplitterRecursiveCharacterTextSplitter',
  version: 1,
  config: {
    name: 'חלוקת קטע ארוך',
    position: [860, 440],
    parameters: { chunkSize: 1200, chunkOverlap: 120, options: { splitCode: 'markdown' } }
  }
});

const loader = documentLoader({
  type: '@n8n/n8n-nodes-langchain.documentDefaultDataLoader',
  version: 1.1,
  config: {
    name: 'טוען הקטעים',
    position: [820, 240],
    parameters: {
      dataType: 'json',
      jsonMode: 'expressionData',
      jsonData: expr('{{ $json.text }}'),
      textSplittingMode: 'custom',
      options: {
        metadata: {
          metadataValues: [
            { name: 'docId', value: expr('{{ $json.docId }}') },
            { name: 'title', value: expr('{{ $json.title }}') },
            { name: 'heading', value: expr('{{ $json.heading }}') },
            { name: 'section', value: expr('{{ $json.section }}') },
            { name: 'updated', value: expr('{{ $json.updated }}') },
            { name: 'file', value: expr('{{ $json.file }}') },
            { name: 'runId', value: expr('{{ $json.runId }}') }
          ]
        }
      }
    },
    subnodes: { textSplitter: splitter }
  }
});

const upload = node({
  type: '@n8n/n8n-nodes-langchain.vectorStoreQdrant',
  version: 1.4,
  config: {
    name: 'העלאה ל-Qdrant',
    position: [700, 0],
    parameters: {
      mode: 'insert',
      qdrantCollection: { __rl: true, mode: 'id', value: 'policies' },
      embeddingBatchSize: 100
    },
    credentials: qdrantCred,
    subnodes: { embedding: embedder, documentLoader: loader }
  },
  output: [{ pageContent: 'משלוחים: משלוח חינם\n...', metadata: { docId: 'POL-SHIPPING' } }]
});

// אינדקס לשדות שהמחיקה מסננת לפיהם. ב-Qdrant Cloud סינון בעדכון עלול להיחסם בלי אינדקס. יצירה חוזרת לא משנה דבר.
const indexDoc = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'אינדקס: מזהה מסמך',
    position: [940, 0],
    executeOnce: true,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 3000,
    parameters: {
      method: 'PUT',
      url: expr("{{ $('חלוקה לקטעים').first().json.qdrantUrl }}/collections/policies/index?wait=true"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'qdrantApi',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: '{ "field_name": "metadata.docId", "field_schema": "keyword" }',
      options: { timeout: 20000 }
    },
    credentials: qdrantCred
  },
  output: [{ result: { status: 'acknowledged' }, status: 'ok' }]
});

const indexRun = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'אינדקס: מזהה הרצה',
    position: [1160, 0],
    executeOnce: true,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 3000,
    parameters: {
      method: 'PUT',
      url: expr("{{ $('חלוקה לקטעים').first().json.qdrantUrl }}/collections/policies/index?wait=true"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'qdrantApi',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: '{ "field_name": "metadata.runId", "field_schema": "keyword" }',
      options: { timeout: 20000 }
    },
    credentials: qdrantCred
  },
  output: [{ result: { status: 'acknowledged' }, status: 'ok' }]
});

// מוחקים את הקטעים הישנים של המסמכים שעלו עכשיו: אותו docId, הרצה אחרת. רק אחרי שההעלאה הצליחה.
const removeOld = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'מחיקת הגרסה הקודמת',
    position: [1380, 0],
    executeOnce: true,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 3000,
    parameters: {
      method: 'POST',
      url: expr("{{ $('חלוקה לקטעים').first().json.qdrantUrl }}/collections/policies/points/delete?wait=true"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'qdrantApi',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify({ filter: { must: [{ key: 'metadata.docId', match: { any: [...new Set($('חלוקה לקטעים').all().map(i => i.json.docId))] } }], must_not: [{ key: 'metadata.runId', match: { value: $('חלוקה לקטעים').first().json.runId } }] } }) }}"),
      options: { timeout: 20000 }
    },
    credentials: qdrantCred
  },
  output: [{ result: { status: 'acknowledged' }, status: 'ok' }]
});

const summary = node({
  type: 'n8n-nodes-base.set',
  version: 3.5,
  config: {
    name: 'סיכום',
    position: [1600, 0],
    executeOnce: true,
    parameters: {
      mode: 'manual',
      assignments: {
        assignments: [
          { id: 'wf6-docs', name: 'documents', value: expr("{{ [...new Set($('חלוקה לקטעים').all().map(i => i.json.docId))].join(', ') }}"), type: 'string' },
          { id: 'wf6-chunks', name: 'chunks', value: expr("{{ $('חלוקה לקטעים').all().length }}"), type: 'number' },
          { id: 'wf6-collection', name: 'collection', value: 'policies', type: 'string' },
          { id: 'wf6-run', name: 'runId', value: expr("{{ $('חלוקה לקטעים').first().json.runId }}"), type: 'string' },
          { id: 'wf6-cleanup', name: 'oldVersionRemoved', value: expr('{{ $json.status }}'), type: 'string' }
        ]
      }
    }
  },
  output: [{ documents: 'POL-SHIPPING, POL-RETURNS', chunks: 55, collection: 'policies', runId: '1', oldVersionRemoved: 'ok' }]
});

const noteMain = sticky('## WF6 · העלאת המדיניות ל-Qdrant\nמכניס את מסמכי המדיניות (docs/rag בריפו) לאוסף `policies`, שממנו בוט השירות עונה.\n**איך מריצים:** "Execute workflow" ← נפתח טופס ← בוחרים את קובצי 01–11 מ-docs/rag ← "העלאה ל-Qdrant".\n**לא מפרסמים** (D-15): רץ רק ידנית, ורק כשמסמך משתנה. embeddings עולים כסף בכל הרצה.\nכל ## במסמך הוא קטע אחד, עם המסמך והכותרת שלו. מזה נבנית שורת המקור בתשובת הבוט.', [uploadForm, settings, chunker, upload], { color: 4 });
const noteUrl = sticky('### הגדרות\nכתובת האשכול ב-Qdrant Cloud, עם :6333 בסוף. המפתח לא כאן: הוא ב-credential "AI-ERP Qdrant".', [settings], { color: 3 });
const noteSwap = sticky('### החלפה בלי חור\nקודם מעלים את הגרסה החדשה, ורק אחר כך מוחקים את הקטעים הישנים של אותם מסמכים (מזהה הרצה אחר).\nאם ההעלאה נכשלת, הגרסה הקודמת נשארת והבוט ממשיך לענות. מסמך שלא הועלה הפעם לא נמחק.', [indexDoc, indexRun, removeOld, summary], { color: 5 });

export default workflow('ai-erp-wf6', 'AI-ERP · WF6 העלאת המדיניות ל-Qdrant (טופס ידני, מחליף גרסה קודמת)')
  .add(uploadForm)
  .to(settings)
  .to(chunker)
  .to(upload)
  .to(indexDoc)
  .to(indexRun)
  .to(removeOld)
  .to(summary)
  .add(noteMain)
  .add(noteUrl)
  .add(noteSwap);
