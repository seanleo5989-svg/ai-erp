// WF7 · העלאת המוצרים ל-Qdrant. תבנית ל-n8n Workflow SDK.
// הבנייה: python scripts/build_wf7.py  ← כותב workflows/src/wf7.sdk.js (מחוץ לגיט) עם הקוד מ-wf7-products.js ומזהי Airtable וה-credentials המקומיים.
import { workflow, node, trigger, sticky, ifElse, expr, embeddings, documentLoader, textSplitter } from '@n8n/workflow-sdk';

const atBase = { __rl: true, mode: 'id', value: '__AT_BASE_ID__', cachedResultName: 'AI-ERP' };
const tProducts = { __rl: true, mode: 'id', value: '__AT_TABLE_PRODUCTS__', cachedResultName: 'Products' };
const atCred = { airtableOAuth2Api: { id: '__N8N_AIRTABLE_CRED_ID__', name: 'Airtable account' } };
const qdrantCred = { qdrantApi: { id: '__N8N_QDRANT_CRED_ID__', name: 'AI-ERP Qdrant' } };
const openAiCred = { openAiApi: { id: '__N8N_OPENAI_CRED_ID__', name: 'OpenAI account' } };

const manualRun = trigger({
  type: 'n8n-nodes-base.manualTrigger',
  version: 1,
  config: { name: 'הפעלה ידנית', position: [-340, 60] },
  output: [{}]
});

const fromWorkflow = trigger({
  type: 'n8n-nodes-base.executeWorkflowTrigger',
  version: 1.1,
  config: {
    name: 'הפעלה מ-workflow אחר',
    position: [-340, 220],
    parameters: { inputSource: 'passthrough' }
  },
  output: [{}]
});

const settings = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'הגדרות',
    position: [220, 0],
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
          { id: 'wf7-qdrant-url', name: 'qdrantUrl', value: '__QDRANT_URL__', type: 'string' }
        ]
      }
    }
  },
  output: [{ qdrantUrl: 'https://xxxx.cloud.qdrant.io:6333' }]
});

// alwaysOutputData: טבלה ריקה מגיעה לקוד כפריט ריק, והקוד עוצר עם הסבר (ולא מסתיים בשקט)
const allProducts = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'כל המוצרים',
    position: [440, 0],
    executeOnce: true,
    alwaysOutputData: true,
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      resource: 'record',
      operation: 'search',
      authentication: 'airtableOAuth2Api',
      base: atBase,
      table: tProducts,
      returnAll: true,
      options: { fields: ['ProductId', 'Name', 'Category', 'Price', 'InStock', 'Description'] }
    },
    credentials: atCred
  },
  output: [{ id: 'recP1', ProductId: 'SE-LT-1001', Name: "Apple MacBook Pro 14 אינץ' עם שבב M4 Pro", Category: 'מחשבים ניידים', Price: 10490, InStock: true, Description: 'מחשב העבודה המקצועי של Apple. אחריות 36 חודשים.' }]
});

const builder = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'בניית טקסט למוצרים',
    position: [660, 0],
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __PRODUCTS_CODE__ }
  },
  output: [{ productId: 'SE-LT-1001', name: "Apple MacBook Pro 14 אינץ' עם שבב M4 Pro", brand: 'Apple', category: 'מחשבים ניידים', price: 10490, inStock: true, warrantyMonths: 36, text: "Apple MacBook Pro 14 אינץ' עם שבב M4 Pro\nמק\"ט: SE-LT-1001\n...", runId: '1', updated: '2026-12-06', qdrantUrl: 'https://xxxx.cloud.qdrant.io:6333' }]
});

const embedder = embeddings({
  type: '@n8n/n8n-nodes-langchain.embeddingsOpenAi',
  version: 1.2,
  config: {
    name: 'Embeddings (OpenAI)',
    position: [800, 240],
    parameters: { model: 'text-embedding-3-small', options: { dimensions: 1536 } },
    credentials: openAiCred
  }
});

// טקסט של מוצר קצר מ-3000 תווים (הקוד עוצר אחרת), ולכן כל מוצר נשאר נקודה אחת ב-Qdrant
const splitter = textSplitter({
  type: '@n8n/n8n-nodes-langchain.textSplitterRecursiveCharacterTextSplitter',
  version: 1,
  config: {
    name: 'בלי חיתוך מוצר',
    position: [1060, 440],
    parameters: { chunkSize: 4000, chunkOverlap: 0, options: {} }
  }
});

const loader = documentLoader({
  type: '@n8n/n8n-nodes-langchain.documentDefaultDataLoader',
  version: 1.1,
  config: {
    name: 'טוען המוצרים',
    position: [1020, 240],
    parameters: {
      dataType: 'json',
      jsonMode: 'expressionData',
      jsonData: expr('{{ $json.text }}'),
      textSplittingMode: 'custom',
      options: {
        metadata: {
          metadataValues: [
            { name: 'productId', value: expr('{{ $json.productId }}') },
            { name: 'name', value: expr('{{ $json.name }}') },
            { name: 'category', value: expr('{{ $json.category }}') },
            { name: 'price', value: expr('{{ $json.price }}') },
            { name: 'inStock', value: expr('{{ $json.inStock }}') },
            { name: 'runId', value: expr('{{ $json.runId }}') },
            { name: 'updated', value: expr('{{ $json.updated }}') }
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
    position: [900, 0],
    parameters: {
      mode: 'insert',
      qdrantCollection: { __rl: true, mode: 'id', value: 'products' },
      embeddingBatchSize: 100
    },
    credentials: qdrantCred,
    subnodes: { embedding: embedder, documentLoader: loader }
  },
  output: [{ pageContent: "Apple MacBook Pro 14 אינץ' עם שבב M4 Pro\n...", metadata: { productId: 'SE-LT-1001', runId: '1' } }]
});

// אינדקס לשדה שהספירה והמחיקה מסננות לפיו. ב-Qdrant Cloud סינון בעדכון עלול להיחסם בלי אינדקס. יצירה חוזרת לא משנה דבר.
const indexRun = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'אינדקס: מזהה הרצה',
    position: [1140, 0],
    executeOnce: true,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 3000,
    parameters: {
      method: 'PUT',
      url: expr("{{ $('בניית טקסט למוצרים').first().json.qdrantUrl }}/collections/products/index?wait=true"),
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

const countNew = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'ספירת הגרסה החדשה',
    position: [1360, 0],
    executeOnce: true,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 3000,
    parameters: {
      method: 'POST',
      url: expr("{{ $('בניית טקסט למוצרים').first().json.qdrantUrl }}/collections/products/points/count"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'qdrantApi',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify({ exact: true, filter: { must: [{ key: 'metadata.runId', match: { value: $('בניית טקסט למוצרים').first().json.runId } }] } }) }}"),
      options: { timeout: 20000 }
    },
    credentials: qdrantCred
  },
  output: [{ result: { count: 27 }, status: 'ok' }]
});

const allUploaded = ifElse({
  version: 2.2,
  config: {
    name: 'כל המוצרים עלו?',
    position: [1580, 0],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{
          leftValue: expr('{{ $json.result.count }}'),
          rightValue: expr("{{ $('בניית טקסט למוצרים').all().length }}"),
          operator: { type: 'number', operation: 'gte' }
        }],
        combinator: 'and'
      }
    }
  }
});

// כל הקטלוג עולה בכל הרצה, ולכן מוחקים כל נקודה של הרצה קודמת. גם מוצר שנמחק מ-Airtable יוצא מהבוט.
const removeOld = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'מחיקת הגרסה הקודמת',
    position: [1800, -100],
    executeOnce: true,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 3000,
    parameters: {
      method: 'POST',
      url: expr("{{ $('בניית טקסט למוצרים').first().json.qdrantUrl }}/collections/products/points/delete?wait=true"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'qdrantApi',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify({ filter: { must_not: [{ key: 'metadata.runId', match: { value: $('בניית טקסט למוצרים').first().json.runId } }] } }) }}"),
      options: { timeout: 20000 }
    },
    credentials: qdrantCred
  },
  output: [{ result: { operation_id: 1, status: 'completed' }, status: 'ok' }]
});

const summary = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'סיכום',
    position: [2020, -100],
    executeOnce: true,
    parameters: {
      mode: 'manual',
      assignments: {
        assignments: [
          { id: 'wf7-products', name: 'products', value: expr("{{ $('בניית טקסט למוצרים').all().length }}"), type: 'number' },
          { id: 'wf7-in-stock', name: 'inStock', value: expr("{{ $('בניית טקסט למוצרים').all().filter(i => i.json.inStock).length }}"), type: 'number' },
          { id: 'wf7-points', name: 'pointsInQdrant', value: expr("{{ $('ספירת הגרסה החדשה').first().json.result.count }}"), type: 'number' },
          { id: 'wf7-collection', name: 'collection', value: 'products', type: 'string' },
          { id: 'wf7-run', name: 'runId', value: expr("{{ $('בניית טקסט למוצרים').first().json.runId }}"), type: 'string' },
          { id: 'wf7-cleanup', name: 'oldVersionRemoved', value: expr('{{ $json.status }}'), type: 'string' }
        ]
      }
    }
  },
  output: [{ products: 27, inStock: 26, pointsInQdrant: 27, collection: 'products', runId: '1', oldVersionRemoved: 'ok' }]
});

const stopMissing = node({
  type: 'n8n-nodes-base.stopAndError',
  version: 1,
  config: {
    name: 'עצירה: חסרים מוצרים ב-Qdrant',
    position: [1800, 120],
    parameters: {
      errorType: 'errorMessage',
      errorMessage: expr("{{ 'ב-Qdrant נספרו ' + $json.result.count + ' מוצרים מההרצה הזאת, ונשלחו ' + $('בניית טקסט למוצרים').all().length + '. הגרסה הקודמת לא נמחקה. בודקים את ההרצה ומריצים שוב.' }}")
    }
  }
});

const noteMain = sticky('## WF7 · העלאת המוצרים ל-Qdrant\nמכניס את קטלוג המוצרים מ-Airtable (טבלת Products: 27 הדגמים של החנות) לאוסף `products`, שממנו בוט השירות עונה על מחיר, מלאי ואחריות.\n**איך מריצים:** "Execute workflow", או מ-workflow אחר אחרי שינוי בקטלוג.\n**לא מפרסמים:** רץ רק כשמוצר משתנה. embeddings עולים כסף בכל הרצה (27 מוצרים: פחות מסנט).', [manualRun, fromWorkflow], { color: 4 });
const noteRead = sticky('### 📥 קריאת המוצרים\nב"הגדרות": כתובת האשכול ב-Qdrant Cloud, עם :6333 בסוף. המפתח לא כאן: הוא ב-credential "AI-ERP Qdrant".\nכל רשומות Products נקראות. טבלה ריקה עוצרת את ההרצה.', [settings, allProducts], { color: 5 });
const noteText = sticky('### 📝 טקסט ו-embeddings\nלכל מוצר טקסט אחד בעברית: שם, מק"ט, מותג, קטגוריה, מחיר כולל מע"מ, אחריות, מלאי ותיאור. נקודה אחת ב-Qdrant לכל מוצר.\nלפני שמשלמים: עוצר אם אין מוצרים, יש מזהה כפול, יש יותר מ-100 מוצרים או שכתובת Qdrant חסרה.', [builder, upload], { color: 6 });
const noteSwap = sticky('### ❗ החלפה בלי חור\nקודם מעלים את הגרסה החדשה וסופרים אותה. רק אם כל המוצרים עלו, מוחקים את כל הנקודות מהרצות קודמות.\nאם משהו נכשל, הגרסה הקודמת נשארת והבוט ממשיך לענות.', [indexRun, countNew, allUploaded, removeOld, summary, stopMissing], { color: 3 });

export default workflow('ai-erp-wf7', 'AI-ERP · WF7 העלאת המוצרים ל-Qdrant (ידני או מ-workflow אחר, מחליף גרסה קודמת)')
  .add(manualRun)
  .to(settings)
  .add(fromWorkflow)
  .to(settings)
  .add(settings)
  .to(allProducts)
  .to(builder)
  .to(upload)
  .to(indexRun)
  .to(countNew)
  .to(allUploaded.onTrue(removeOld.to(summary)).onFalse(stopMissing))
  .add(noteMain)
  .add(noteRead)
  .add(noteText)
  .add(noteSwap);
