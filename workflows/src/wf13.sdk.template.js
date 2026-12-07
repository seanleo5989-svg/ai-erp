import { workflow, node, trigger, sticky, expr, ifElse, switchCase, newCredential } from '@n8n/workflow-sdk';

// WF13 · ה-API של האפליקציה. תבנית: scripts/build_wf13.py מחליף __CODE_*__ בקוד שנבדק מקומית
// (workflows/src/wf13-*.js, tests/wf13-*.test.js), ו-__AT_*__ / __N8N_*__ / __WF3_*__ במזהים מ-config/n8n.local.json.

const atBase = { __rl: true, mode: 'id', value: '__AT_BASE_ID__', cachedResultName: 'AI-ERP' };
const tOrders = { __rl: true, mode: 'id', value: '__AT_TABLE_ORDERS__', cachedResultName: 'Orders' };
const tCustomers = { __rl: true, mode: 'id', value: '__AT_TABLE_CUSTOMERS__', cachedResultName: 'Customers' };
const tProducts = { __rl: true, mode: 'id', value: '__AT_TABLE_PRODUCTS__', cachedResultName: 'Products' };
const tInvoices = { __rl: true, mode: 'id', value: '__AT_TABLE_INVOICES__', cachedResultName: 'Invoices' };
const tLeads = { __rl: true, mode: 'id', value: '__AT_TABLE_LEADS__', cachedResultName: 'Leads' };
const tTasks = { __rl: true, mode: 'id', value: '__AT_TABLE_TASKS__', cachedResultName: 'Tasks' };
const tErrorLog = { __rl: true, mode: 'id', value: '__AT_TABLE_ERRORLOG__', cachedResultName: 'ErrorLog' };
const atCred = { airtableOAuth2Api: { id: '__N8N_AIRTABLE_CRED_ID__', name: 'Airtable account' } };
// עמודות למיפוי defineBelow ב-Airtable ולקלטי תתי-workflow (נבנות ב-scripts/build_wf13.py)
const sLeadInputs = __SCHEMA_LEAD_INPUTS__;
const sCustomer = __SCHEMA_CUSTOMER__;
const sOrder = __SCHEMA_ORDER__;
const sOrderNotes = __SCHEMA_ORDER_NOTES__;
const sOrderStatus = __SCHEMA_ORDER_STATUS__;
const sInvoice = __SCHEMA_INVOICE__;
const sErrorLog = __SCHEMA_ERRORLOG__;
const sTask = __SCHEMA_TASK__;
const sBrainInputs = __SCHEMA_BRAIN_INPUTS__;
const sTaskStatus = __SCHEMA_TASK_STATUS__;
const ORIGINS = 'http://127.0.0.1:8795,http://localhost:8795,https://seanleo5989-svg.github.io';
const respondHeaders = { entries: [{ name: 'Cache-Control', value: 'no-store' }, { name: 'X-Content-Type-Options', value: 'nosniff' }] };
const routeOpts = { caseSensitive: true, leftValue: '', typeValidation: 'strict' };
const trueOpts = { caseSensitive: true, leftValue: '', typeValidation: 'loose' };
// B6 (R51): כל 11 צמתי הכתיבה ל-Airtable. 2 ניסיונות בהפרש 2 שניות, ואז היציאה האדומה
// ← "כשל בשמירה": תשובת 503 קצרה בעברית (בלי פרטים פנימיים) ורשומה ב-ErrorLog
const writeSafety = { retryOnFail: true, maxTries: 2, waitBetweenTries: 2000, onError: 'continueErrorOutput' };

/* =================== 📥 Webhook ציבורי: ai-erp-public =================== */

const webPublic = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2,
  config: {
    name: 'בקשה מהאתר',
    position: [0, 520],
    parameters: { httpMethod: 'POST', path: 'ai-erp-public', responseMode: 'responseNode', options: { allowedOrigins: ORIGINS } },
  },
  output: [{ headers: { origin: 'http://127.0.0.1:8795', 'x-forwarded-for': '10.0.0.1' }, body: { action: 'order.track', payload: { email: 'noa.levi@example.com', orderId: 'ORD-0001' } } }],
});

const checkPublic = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'בדיקת הבקשה', position: [220, 520], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_PUBLIC_CHECK__ } },
  output: [{ route: 'order.track', ip: '10.0.0.1', payload: { email: 'noa.levi@example.com', orderId: 'ORD-0001', storeOrderId: '' }, formula: { order: '{OrderId}="ORD-0001"', customer: 'LOWER({Email})="noa.levi@example.com"' } }],
});

const routePublic = switchCase({
  version: 3.2,
  config: {
    name: 'לפי פעולה (אתר)',
    position: [440, 520],
    parameters: {
      rules: {
        values: [
          { outputKey: 'שגיאה', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'error' }], combinator: 'and' } },
          { outputKey: 'ליד', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'lead.create' }], combinator: 'and' } },
          { outputKey: 'הזמנה', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'order.create' }], combinator: 'and' } },
          { outputKey: 'תשלום', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'payment.confirmed' }], combinator: 'and' } },
          { outputKey: 'מעקב', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'order.track' }], combinator: 'and' } },
          { outputKey: 'צאט', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'chat' }], combinator: 'and' } },
        ],
      },
      options: {},
    },
  },
});

const respondWeb = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: {
    name: 'תשובה לאתר',
    position: [3780, 520],
    parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.response) }}'), options: { responseCode: expr('{{ $json.httpStatus || 200 }}'), responseHeaders: respondHeaders } },
  },
});

/* ----- lead.create ----- */
const leadToWf3 = node({
  type: 'n8n-nodes-base.executeWorkflow',
  version: 1.2,
  config: {
    name: 'שמירת הליד ב-WF3',
    position: [700, 0],
    onError: 'continueRegularOutput',
    parameters: {
      source: 'database',
      workflowId: { __rl: true, mode: 'id', value: '__WF3_WORKFLOW_ID__', cachedResultName: 'AI-ERP · WF3 קליטת לידים' },
      workflowInputs: {
        mappingMode: 'defineBelow',
        value: {
          Name: expr('{{ $json.payload.Name }}'),
          Email: expr('{{ $json.payload.Email }}'),
          Phone: expr('{{ $json.payload.Phone }}'),
          Company: expr('{{ $json.payload.Company }}'),
          Interest: expr('{{ $json.payload.Interest }}'),
          Source: expr('{{ $json.payload.Source }}'),
        },
        matchingColumns: [],
        schema: sLeadInputs,
        attemptToConvertTypes: false,
        convertFieldsToString: true,
      },
      mode: 'once',
      options: { waitForSubWorkflow: true },
    },
  },
  output: [{ ok: true, recordId: 'recLEAD0000000001', status: 'New', isDuplicate: false, email: 'dana@example.com' }],
});

const leadReply = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'תשובת ליד', position: [920, 0], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_LEAD_REPLY__ } },
});

/* ----- order.create ----- */
const allProducts = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'מוצרים', position: [700, 220], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tProducts, returnAll: true, options: { fields: ['ProductId', 'Name', 'Price', 'InStock'] } },
    credentials: atCred,
  },
  output: [{ id: 'recPROD0000000001', createdTime: '2026-12-01T10:00:00.000Z', fields: { ProductId: 'SE-AU-3001', Name: 'אוזניות', Price: 1790, InStock: true } }],
});

const allCustomers = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'לקוחות', position: [920, 220], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tCustomers, returnAll: true, options: { fields: ['CustomerId', 'Email', 'Name', 'Company'] } },
    credentials: atCred,
  },
  output: [{ id: 'recCUST0000000001', createdTime: '2026-12-01T10:00:00.000Z', fields: { CustomerId: 'CUST-0001', Email: 'noa.levi@example.com', Name: 'נועה לוי' } }],
});

const allOrders = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'הזמנות', position: [1140, 220], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders, returnAll: true, options: { fields: ['OrderId', 'StoreOrderId', 'CustomerId', 'Total', 'Status'] } },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000001', createdTime: '2026-12-01T10:00:00.000Z', fields: { OrderId: 'ORD-0001', StoreOrderId: 'SE-10231', CustomerId: 'CUST-0001', Total: 1790, Status: 'Delivered' } }],
});

const computeOrder = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'חישוב ההזמנה', position: [1360, 220], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_ORDER__ } },
  output: [{ route: 'create', httpStatus: 200, needCustomer: true, newCustomer: { CustomerId: 'CUST-0013' }, order: { OrderId: 'ORD-0017' }, response: { ok: true, status: 'created', orderId: 'ORD-0017', total: 1790 } }],
});

const shouldCreate = ifElse({
  version: 2.2,
  config: {
    name: 'ליצור הזמנה?',
    position: [1580, 220],
    parameters: { conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'create' }], combinator: 'and' } },
  },
});

const needCustomer = ifElse({
  version: 2.2,
  config: {
    name: 'לקוח חדש?',
    position: [1800, 140],
    parameters: { conditions: { options: trueOpts, conditions: [{ leftValue: expr('{{ $json.needCustomer }}'), operator: { type: 'boolean', operation: 'true', singleValue: true }, rightValue: '' }], combinator: 'and' } },
  },
});

const createCustomer = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'יצירת לקוח', ...writeSafety,
    position: [2020, 60],
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tCustomers,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          CustomerId: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.CustomerId }}"),
          Name: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.Name }}"),
          Email: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.Email }}"),
          Phone: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.Phone }}"),
          Company: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.Company }}"),
          Type: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.Type }}"),
          City: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.City }}"),
          Notes: expr("{{ $('חישוב ההזמנה').first().json.newCustomer.Notes }}"),
        },
        matchingColumns: [],
        schema: sCustomer,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recCUST0000000013', createdTime: '2026-12-06T10:00:00.000Z', fields: { CustomerId: 'CUST-0013' } }],
});

const createOrder = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'יצירת הזמנה', ...writeSafety,
    position: [2240, 220],
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          OrderId: expr("{{ $('חישוב ההזמנה').first().json.order.OrderId }}"),
          StoreOrderId: expr("{{ $('חישוב ההזמנה').first().json.order.StoreOrderId }}"),
          CustomerId: expr("{{ $('חישוב ההזמנה').first().json.order.CustomerId }}"),
          ProductId: expr("{{ $('חישוב ההזמנה').first().json.order.ProductId }}"),
          Quantity: expr("{{ $('חישוב ההזמנה').first().json.order.Quantity }}"),
          UnitPrice: expr("{{ $('חישוב ההזמנה').first().json.order.UnitPrice }}"),
          Total: expr("{{ $('חישוב ההזמנה').first().json.order.Total }}"),
          Lines: expr("{{ $('חישוב ההזמנה').first().json.order.Lines }}"),
          Status: expr("{{ $('חישוב ההזמנה').first().json.order.Status }}"),
          OrderDate: expr("{{ $('חישוב ההזמנה').first().json.order.OrderDate }}"),
        },
        matchingColumns: [],
        schema: sOrder,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000017', createdTime: '2026-12-06T10:00:00.000Z', fields: { OrderId: 'ORD-0017' } }],
});

const replyOrder = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'תשובה: ההזמנה נשמרה',
    position: [2460, 220],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 'o1', name: 'httpStatus', value: 200, type: 'number' },
        { id: 'o2', name: 'response', value: expr("{{ $('חישוב ההזמנה').first().json.response }}"), type: 'object' },
      ] },
      options: {},
    },
  },
});

/* ----- payment.confirmed (הדמיה) ----- */
const payOrder = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'ההזמנה לתשלום', position: [700, 560], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders, filterByFormula: expr("{{ $('בדיקת הבקשה').first().json.formula.order }}"), returnAll: true, options: {} },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000017', createdTime: '2026-12-06T10:00:00.000Z', fields: { OrderId: 'ORD-0017', CustomerId: 'CUST-0001', Total: 1790, Status: 'New', Lines: 'SE-AU-3001 × 1 · 1,790 ₪' } }],
});

const payCustomer = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'לקוח ההזמנה', position: [920, 560], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tCustomers, filterByFormula: expr("{{ '{CustomerId}=\"' + String(($json.fields || {}).CustomerId || '-').replace(/[^A-Z0-9-]/g, '') + '\"' }}"), returnAll: true, options: { fields: ['CustomerId', 'Email', 'Company'] } },
    credentials: atCred,
  },
  output: [{ id: 'recCUST0000000001', createdTime: '2026-12-01T10:00:00.000Z', fields: { CustomerId: 'CUST-0001', Email: 'noa.levi@example.com' } }],
});

const payInvoices = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'מסמכים להזמנה', position: [1140, 560], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tInvoices, filterByFormula: expr("{{ $('בדיקת הבקשה').first().json.formula.invoices }}"), returnAll: true, options: { fields: ['InvoiceId', 'OrderId', 'Status', 'DocType'] } },
    credentials: atCred,
  },
  output: [{}],
});

const checkPayment = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'בדיקת התשלום', position: [1360, 560], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_PAYMENT__ } },
  output: [{ route: 'pay', httpStatus: 200, recordId: 'recORDR0000000017', marker: 'PAY:TX-111111', notes: 'PAY:TX-111111', needInvoice: true, invoice: { DocType: 'TaxInvoiceReceipt' }, response: { ok: true, status: 'paid', orderId: 'ORD-0017', invoice: 'draft' } }],
});

const routePayment = switchCase({
  version: 3.2,
  config: {
    name: 'תוצאת בדיקת התשלום',
    position: [1580, 560],
    parameters: {
      rules: {
        values: [
          { outputKey: 'ממשיכים', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'pay' }], combinator: 'and' } },
          { outputKey: 'נדחה ונרשם', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'alert' }], combinator: 'and' } },
          { outputKey: 'תשובה בלבד', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'done' }], combinator: 'and' } },
        ],
      },
      options: {},
    },
  },
});

const writeMarker = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'כתיבת סימון התשלום', ...writeSafety,
    position: [1800, 480],
    parameters: {
      resource: 'record', operation: 'update', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders,
      columns: { mappingMode: 'defineBelow', value: { id: expr('{{ $json.recordId }}'), Notes: expr('{{ $json.notes }}') }, matchingColumns: ['id'], schema: sOrderNotes },
      options: { typecast: false },
    },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000017', fields: { Notes: 'PAY:TX-111111' } }],
});

const rereadOrder = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'קריאה חוזרת של ההזמנה',
    position: [2020, 480],
    parameters: { resource: 'record', operation: 'get', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders, id: expr("{{ $('בדיקת התשלום').first().json.recordId }}"), options: {} },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000017', fields: { OrderId: 'ORD-0017', Status: 'New', Notes: 'PAY:TX-111111' } }],
});

const verifyMarker = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'אימות הסימון', position: [2240, 480], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_PAYMENT_VERIFY__ } },
  output: [{ verified: true, httpStatus: 200, response: { ok: true, status: 'paid', orderId: 'ORD-0017' } }],
});

const isOurs = ifElse({
  version: 2.2,
  config: {
    name: 'הסימון שלנו?',
    position: [2460, 480],
    parameters: { conditions: { options: trueOpts, conditions: [{ leftValue: expr('{{ $json.verified }}'), operator: { type: 'boolean', operation: 'true', singleValue: true }, rightValue: '' }], combinator: 'and' } },
  },
});

const markPaid = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'סימון ההזמנה Paid', ...writeSafety,
    position: [2680, 420],
    parameters: {
      resource: 'record', operation: 'update', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders,
      columns: { mappingMode: 'defineBelow', value: { id: expr("{{ $('בדיקת התשלום').first().json.recordId }}"), Status: 'Paid' }, matchingColumns: ['id'], schema: sOrderStatus },
      options: { typecast: false },
    },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000017', fields: { Status: 'Paid' } }],
});

const needDraft = ifElse({
  version: 2.2,
  config: {
    name: 'צריך טיוטת מסמך?',
    position: [2900, 420],
    parameters: { conditions: { options: trueOpts, conditions: [{ leftValue: expr("{{ $('בדיקת התשלום').first().json.needInvoice }}"), operator: { type: 'boolean', operation: 'true', singleValue: true }, rightValue: '' }], combinator: 'and' } },
  },
});

const createDraft = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'טיוטה ב-Invoices', ...writeSafety,
    position: [3120, 360],
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tInvoices,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          DocType: expr("{{ $('בדיקת התשלום').first().json.invoice.DocType }}"),
          CustomerId: expr("{{ $('בדיקת התשלום').first().json.invoice.CustomerId }}"),
          OrderId: expr("{{ $('בדיקת התשלום').first().json.invoice.OrderId }}"),
          Description: expr("{{ $('בדיקת התשלום').first().json.invoice.Description }}"),
          Total: expr("{{ $('בדיקת התשלום').first().json.invoice.Total }}"),
          PaymentStatus: expr("{{ $('בדיקת התשלום').first().json.invoice.PaymentStatus }}"),
          Status: 'Draft',
        },
        matchingColumns: [],
        schema: sInvoice,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recINVC0000000001', fields: { Status: 'Draft' } }],
});

const replyPaid = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'תשובה: התשלום נקלט',
    position: [3340, 420],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 'p1', name: 'httpStatus', value: 200, type: 'number' },
        { id: 'p2', name: 'response', value: expr("{{ $('בדיקת התשלום').first().json.response }}"), type: 'object' },
      ] },
      options: {},
    },
  },
});

const logPayIssue = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'רישום ב-ErrorLog', ...writeSafety,
    position: [1800, 680],
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tErrorLog,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          Summary: expr("{{ $('בדיקת התשלום').first().json.errorLog.Summary }}"),
          Workflow: expr('{{ $workflow.name }}'),
          Node: 'בדיקת התשלום',
          Message: expr("{{ $('בדיקת התשלום').first().json.errorLog.Message + ' (הרצה ' + $execution.id + ')' }}"),
          RecordRef: expr("{{ $('בדיקת התשלום').first().json.errorLog.RecordRef }}"),
          Severity: 'High',
          Status: 'Open',
        },
        matchingColumns: [],
        schema: sErrorLog,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recERRL0000000001', fields: { Status: 'Open' } }],
});

const payTask = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'משימה לבדיקת התשלום', ...writeSafety,
    position: [2020, 680],
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tTasks,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          Title: expr("{{ $('בדיקת התשלום').first().json.task.Title }}"),
          Status: 'Open',
          DueDate: expr("{{ $('בדיקת התשלום').first().json.task.DueDate }}"),
          Priority: 'High',
          Type: 'Ops',
          Channel: 'Store',
          RelatedId: expr("{{ $('בדיקת התשלום').first().json.task.RelatedId }}"),
          Notes: expr("{{ $('בדיקת התשלום').first().json.task.Notes }}"),
        },
        matchingColumns: [],
        schema: sTask,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recTASK0000000001', fields: { Status: 'Open' } }],
});

const replyRejected = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'תשובה: התשלום נדחה',
    position: [2240, 680],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 'r1', name: 'httpStatus', value: 200, type: 'number' },
        { id: 'r2', name: 'response', value: expr("{{ $('בדיקת התשלום').first().json.response }}"), type: 'object' },
      ] },
      options: {},
    },
  },
});

/* ----- order.track ----- */
const trackOrder = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'הזמנה למעקב', position: [700, 880], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders, filterByFormula: expr("{{ $('בדיקת הבקשה').first().json.formula.order }}"), returnAll: true, options: { fields: ['OrderId', 'StoreOrderId', 'CustomerId', 'Status', 'OrderDate', 'Total'] } },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000001', fields: { OrderId: 'ORD-0001', CustomerId: 'CUST-0001', Status: 'Shipped' } }],
});

const trackCustomer = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'לקוח למעקב', position: [920, 880], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tCustomers, filterByFormula: expr("{{ $('בדיקת הבקשה').first().json.formula.customer }}"), returnAll: true, options: { fields: ['CustomerId', 'Email'] } },
    credentials: atCred,
  },
  output: [{ id: 'recCUST0000000001', fields: { CustomerId: 'CUST-0001', Email: 'noa.levi@example.com' } }],
});

const trackReply = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'תשובת מעקב', position: [1140, 880], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_TRACK__ } },
});

/* ----- chat ----- */
const serviceBrain = node({
  type: 'n8n-nodes-base.executeWorkflow',
  version: 1.2,
  config: {
    name: 'מוח השירות',
    position: [700, 1060],
    onError: 'continueRegularOutput',
    parameters: {
      source: 'database',
      workflowId: { __rl: true, mode: 'id', value: '__SERVICE_BRAIN_WORKFLOW_ID__', cachedResultName: 'AI-ERP · WF5b מוח סוכן השירות' },
      workflowInputs: {
        mappingMode: 'defineBelow',
        value: { channel: 'web', sessionId: expr('{{ $json.payload.sessionId }}'), text: expr('{{ $json.payload.text }}') },
        matchingColumns: [],
        schema: sBrainInputs,
        attemptToConvertTypes: false,
        convertFieldsToString: true,
      },
      mode: 'each',
      options: { waitForSubWorkflow: true },
    },
  },
});

const chatReply = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: "תשובת הצ'אט", position: [920, 1060], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_CHAT_REPLY__ } },
});

/* =================== 📝 Webhook לצוות: ai-erp-staff =================== */

const webStaff = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2,
  config: {
    name: 'בקשה מהצוות',
    position: [0, 1900],
    parameters: { httpMethod: 'POST', path: 'ai-erp-staff', authentication: 'headerAuth', responseMode: 'responseNode', options: { allowedOrigins: ORIGINS } },
    credentials: { httpHeaderAuth: newCredential('AI-ERP · קוד צוות') },
  },
  output: [{ headers: { origin: 'http://127.0.0.1:8795' }, body: { action: 'dashboard', payload: {} } }],
});

const checkStaff = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'בדיקת בקשת צוות', position: [220, 1900], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_STAFF_CHECK__ } },
  output: [{ route: 'dashboard', payload: {}, formula: {} }],
});

const routeStaff = switchCase({
  version: 3.2,
  config: {
    name: 'לפי פעולה (צוות)',
    position: [440, 1900],
    parameters: {
      rules: {
        values: [
          { outputKey: 'שגיאה', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'error' }], combinator: 'and' } },
          { outputKey: 'לוח בקרה', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'dashboard' }], combinator: 'and' } },
          { outputKey: 'רשימה', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'list' }], combinator: 'and' } },
          { outputKey: 'טיוטת מסמך', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'invoice.draft' }], combinator: 'and' } },
          { outputKey: 'סטטוס הזמנה', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'order.status' }], combinator: 'and' } },
          { outputKey: 'משימה', conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'task.update' }], combinator: 'and' } },
        ],
      },
      options: {},
    },
  },
});

const respondStaff = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: {
    name: 'תשובה לצוות',
    position: [2900, 1900],
    parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.response) }}'), options: { responseCode: expr('{{ $json.httpStatus || 200 }}'), responseHeaders: respondHeaders } },
  },
});

/* ----- dashboard (R42) ----- */
const dashInvoices = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'מסמכים', position: [700, 1400], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tInvoices, returnAll: true, options: { fields: ['Status', 'DocType', 'IssueDate', 'Total', 'PaymentStatus'] } },
    credentials: atCred,
  },
  output: [{ id: 'recINVC0000000001', fields: { Status: 'Issued', DocType: 'TaxInvoiceReceipt', IssueDate: '2026-12-05', Total: 1790, PaymentStatus: 'Paid' } }],
});

const dashLeads = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'לידים', position: [920, 1400], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tLeads, returnAll: true, options: { fields: ['Status'] } },
    credentials: atCred,
  },
  output: [{ id: 'recLEAD0000000001', fields: { Status: 'New' } }],
});

const dashTasks = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'משימות', position: [1140, 1400], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tTasks, returnAll: true, options: { fields: ['Title', 'Type', 'Status', 'DueDate', 'Priority'] } },
    credentials: atCred,
  },
  output: [{ id: 'recTASK0000000001', fields: { Title: 'להתקשר', Status: 'Open', DueDate: '2026-12-06', Priority: 'High' } }],
});

const dashOrders = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'הזמנות לצוות', position: [1360, 1400], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders, returnAll: true, options: { fields: ['Status'] } },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000001', fields: { Status: 'New' } }],
});

const dashCompute = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'חישוב לוח הבקרה', position: [1580, 1400], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_DASHBOARD__ } },
});

/* ----- list ----- */
const listTable = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'רשימה מהטבלה', position: [700, 1580], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: {
      resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase,
      table: { __rl: true, mode: 'id', value: expr("{{ ({ Orders: '__AT_TABLE_ORDERS__', Invoices: '__AT_TABLE_INVOICES__', Leads: '__AT_TABLE_LEADS__', Tasks: '__AT_TABLE_TASKS__', Customers: '__AT_TABLE_CUSTOMERS__', Products: '__AT_TABLE_PRODUCTS__', ErrorLog: '__AT_TABLE_ERRORLOG__' })[$json.payload.table] }}") },
      returnAll: true,
      options: {},
    },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000001', createdTime: '2026-12-01T10:00:00.000Z', fields: { OrderId: 'ORD-0001', Status: 'New', Notes: 'פנימי' } }],
});

const listFilter = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'סינון השדות', position: [920, 1580], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_LIST__ } },
});

/* ----- invoice.draft (R27) ----- */
const draftOrder = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'הזמנה לטיוטה', position: [700, 1760], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders, filterByFormula: expr("{{ $('בדיקת בקשת צוות').first().json.formula.order }}"), returnAll: true, options: { fields: ['OrderId', 'Status'] } },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000004', fields: { OrderId: 'ORD-0004', Status: 'Paid' } }],
});

const draftAllowed = ifElse({
  version: 2.2,
  config: {
    name: 'ההזמנה פתוחה למסמך?',
    position: [920, 1760],
    executeOnce: true,
    parameters: { conditions: { options: trueOpts, conditions: [{ leftValue: expr("{{ !['Cancelled', 'Refunded'].includes(String(($json.fields || {}).Status || '')) }}"), operator: { type: 'boolean', operation: 'true', singleValue: true }, rightValue: '' }], combinator: 'and' } },
  },
});

const replyClosed = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'תשובה: ההזמנה סגורה',
    position: [1140, 1840],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 'c1', name: 'httpStatus', value: 200, type: 'number' },
        { id: 'c2', name: 'response', value: expr("{{ ({ ok: false, status: 'rejected', reason: 'order_closed', message: 'ההזמנה בוטלה או זוכתה, ולכן לא מפיקים לה מסמך מס' }) }}"), type: 'object' },
      ] },
      options: {},
    },
  },
});

const manualDraft = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'טיוטת מסמך ידנית', ...writeSafety,
    position: [1140, 1700],
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tInvoices,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          DocType: expr("{{ $('בדיקת בקשת צוות').first().json.payload.draft.DocType }}"),
          CustomerId: expr("{{ $('בדיקת בקשת צוות').first().json.payload.draft.CustomerId }}"),
          OrderId: expr("{{ $('בדיקת בקשת צוות').first().json.payload.draft.OrderId }}"),
          Description: expr("{{ $('בדיקת בקשת צוות').first().json.payload.draft.Description }}"),
          Total: expr("{{ $('בדיקת בקשת צוות').first().json.payload.draft.Total }}"),
          PaymentStatus: expr("{{ $('בדיקת בקשת צוות').first().json.payload.draft.PaymentStatus }}"),
          Status: 'Draft',
        },
        matchingColumns: [],
        schema: sInvoice,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recINVC0000000002', fields: { Status: 'Draft' } }],
});

const replyDraft = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'תשובה: טיוטה נוצרה',
    position: [1360, 1700],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 'd1', name: 'httpStatus', value: 200, type: 'number' },
        { id: 'd2', name: 'response', value: expr("{{ ({ ok: true, status: 'draft', recordId: $json.id, message: 'הטיוטה נשמרה. WF1 בודק אותה ומפיק מספר' }) }}"), type: 'object' },
      ] },
      options: {},
    },
  },
});

/* ----- order.status ----- */
const stOrder = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'הזמנה לעדכון', position: [700, 1940], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders, filterByFormula: expr("{{ $('בדיקת בקשת צוות').first().json.formula.order }}"), returnAll: true, options: {} },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000002', fields: { OrderId: 'ORD-0002', CustomerId: 'CUST-0005', Status: 'New', Total: 13257 } }],
});

const stCustomer = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'לקוח להזמנה לעדכון', position: [920, 1940], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tCustomers, filterByFormula: expr("{{ '{CustomerId}=\"' + String(($json.fields || {}).CustomerId || '-').replace(/[^A-Z0-9-]/g, '') + '\"' }}"), returnAll: true, options: { fields: ['CustomerId', 'Company'] } },
    credentials: atCred,
  },
  output: [{ id: 'recCUST0000000005', fields: { CustomerId: 'CUST-0005' } }],
});

const stInvoices = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'מסמכים להזמנה לעדכון', position: [1140, 1940], executeOnce: true, alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
    parameters: { resource: 'record', operation: 'search', authentication: 'airtableOAuth2Api', base: atBase, table: tInvoices, filterByFormula: expr("{{ $('בדיקת בקשת צוות').first().json.formula.invoices }}"), returnAll: true, options: { fields: ['InvoiceId', 'OrderId', 'Status', 'DocType'] } },
    credentials: atCred,
  },
  output: [{}],
});

const stCheck = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'בדיקת מעבר סטטוס', position: [1360, 1940], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_ORDER_STATUS__ } },
  output: [{ route: 'update', httpStatus: 200, recordId: 'recORDR0000000002', status: 'Paid', needInvoice: true, invoice: { DocType: 'TaxInvoiceReceipt' }, response: { ok: true, status: 'updated' } }],
});

const stShouldUpdate = ifElse({
  version: 2.2,
  config: {
    name: 'לעדכן?',
    position: [1580, 1940],
    parameters: { conditions: { options: routeOpts, conditions: [{ leftValue: expr('{{ $json.route }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'update' }], combinator: 'and' } },
  },
});

const stUpdate = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'עדכון סטטוס ההזמנה', ...writeSafety,
    position: [1800, 1900],
    parameters: {
      resource: 'record', operation: 'update', authentication: 'airtableOAuth2Api', base: atBase, table: tOrders,
      columns: { mappingMode: 'defineBelow', value: { id: expr('{{ $json.recordId }}'), Status: expr('{{ $json.status }}') }, matchingColumns: ['id'], schema: sOrderStatus },
      options: { typecast: false },
    },
    credentials: atCred,
  },
  output: [{ id: 'recORDR0000000002', fields: { Status: 'Paid' } }],
});

const stNeedDraft = ifElse({
  version: 2.2,
  config: {
    name: 'טיוטה לאישור ידני?',
    position: [2020, 1900],
    parameters: { conditions: { options: trueOpts, conditions: [{ leftValue: expr("{{ $('בדיקת מעבר סטטוס').first().json.needInvoice }}"), operator: { type: 'boolean', operation: 'true', singleValue: true }, rightValue: '' }], combinator: 'and' } },
  },
});

const stDraft = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'טיוטה מאישור תשלום ידני', ...writeSafety,
    position: [2240, 1840],
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tInvoices,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          DocType: expr("{{ $('בדיקת מעבר סטטוס').first().json.invoice.DocType }}"),
          CustomerId: expr("{{ $('בדיקת מעבר סטטוס').first().json.invoice.CustomerId }}"),
          OrderId: expr("{{ $('בדיקת מעבר סטטוס').first().json.invoice.OrderId }}"),
          Description: expr("{{ $('בדיקת מעבר סטטוס').first().json.invoice.Description }}"),
          Total: expr("{{ $('בדיקת מעבר סטטוס').first().json.invoice.Total }}"),
          PaymentStatus: 'Paid',
          Status: 'Draft',
        },
        matchingColumns: [],
        schema: sInvoice,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recINVC0000000003', fields: { Status: 'Draft' } }],
});

const replyStatus = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'תשובה: הסטטוס עודכן',
    position: [2460, 1900],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 's1', name: 'httpStatus', value: 200, type: 'number' },
        { id: 's2', name: 'response', value: expr("{{ $('בדיקת מעבר סטטוס').first().json.response }}"), type: 'object' },
      ] },
      options: {},
    },
  },
});

/* ----- task.update ----- */
const taskUpdate = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'עדכון משימה', ...writeSafety,
    position: [700, 2120],
    parameters: {
      resource: 'record', operation: 'update', authentication: 'airtableOAuth2Api', base: atBase, table: tTasks,
      columns: { mappingMode: 'defineBelow', value: { id: expr('{{ $json.payload.recordId }}'), Status: expr('{{ $json.payload.status }}') }, matchingColumns: ['id'], schema: sTaskStatus },
      options: { typecast: false },
    },
    credentials: atCred,
  },
  output: [{ id: 'recTASK0000000001', fields: { Status: 'Done' } }],
});

const replyTask = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'תשובה: המשימה עודכנה',
    position: [920, 2120],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 't1', name: 'httpStatus', value: 200, type: 'number' },
        { id: 't2', name: 'response', value: expr("{{ ({ ok: true, status: 'updated', recordId: $json.id, taskStatus: $json.fields.Status }) }}"), type: 'object' },
      ] },
      options: {},
    },
  },
});

/* ----- B6: כשל בשמירה ל-Airtable (אחרי 2 ניסיונות) ----- */
// אותו קוד בשני הצמתים (workflows/src/wf13-write-error.js). הרשומה ב-ErrorLog לא חוסמת: אם גם היא נכשלת, התשובה כבר יצאה
const writeErrorSample = [{ httpStatus: 503, response: { ok: false, status: 'unavailable', error: 'write_failed', message: 'לא הצלחנו לשמור את ההזמנה במערכת כרגע. היא שמורה אצלך בדפדפן, ותישלח שוב אוטומטית.' }, errorLog: { Summary: 'כשל בשמירה ל-Airtable: יצירת הזמנה', Workflow: 'WF13 API לאפליקציה', Node: 'יצירת הזמנה', Message: 'פעולה: order.create. rate limit', RecordRef: 'ORD-0018', Severity: 'High', Status: 'Open' } }];
const writeErrorCode = (name, position) => node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name, position, parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: __CODE_WRITE_ERROR__ } },
  output: writeErrorSample,
});
const writeErrorLog = (name, position) => node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name, position, onError: 'continueRegularOutput',
    parameters: {
      resource: 'record', operation: 'create', authentication: 'airtableOAuth2Api', base: atBase, table: tErrorLog,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          Summary: expr('{{ $json.errorLog.Summary }}'),
          Workflow: expr('{{ $workflow.name }}'),
          Node: expr('{{ $json.errorLog.Node }}'),
          Message: expr('{{ $json.errorLog.Message }}'),
          RecordRef: expr('{{ $json.errorLog.RecordRef }}'),
          Severity: 'High',
          Status: 'Open',
        },
        matchingColumns: [],
        schema: sErrorLog,
      },
      options: { typecast: true },
    },
    credentials: atCred,
  },
  output: [{ id: 'recERRL0000000002', fields: { Status: 'Open' } }],
});
const writeErrorWeb = writeErrorCode('כשל בשמירה (אתר)', [2944, 1424]);
const logWriteErrorWeb = writeErrorLog('רישום הכשל (אתר)', [3168, 1424]);
const writeErrorStaff = writeErrorCode('כשל בשמירה (צוות)', [2048, 3824]);
const logWriteErrorStaff = writeErrorLog('רישום הכשל (צוות)', [2272, 3824]);

/* =================== הערות על הקנבס =================== */

const noteMain = sticky('## WF13 · ה-API של האפליקציה\nשני Webhooks (POST, JSON), כל אחד עם צומת תשובה משלו.\n**ai-erp-public**: החנות והטופס. בלי סוד, כי לאתר אין שרת. ההגנה: בדיקת מבנה ואורך, רשימת מקורות (CORS), ומגבלת קצב לכל IP.\n**ai-erp-staff**: מערכת הצוות. כותרת x-aierp-key (credential "AI-ERP · קוד צוות"). הקוד נשמר בדפדפן רק לזמן הלשונית.\n**לא מפרסמים** עד ששון מאשר. מחירים תמיד מ-Products, אף פעם לא מהדפדפן.\nהקוד של צמתי ה-Code: workflows/src/wf13-*.js, נבדק ב-tests/wf13-*.test.js.', [webPublic, checkPublic, routePublic, webStaff, checkStaff, routeStaff], { color: 4 });
const notePublic = sticky('## 📥 מהאתר\nליד ← WF3. הזמנה ← חישוב מחדש, לקוח לפי מייל, ORD הבא, ואותו SE פעמיים מחזיר את הקיימת.\nתשלום (הדמיה) ← סכום באגורות, רק מ-New, סימון PAY:<txId> ב-Notes וקריאה חוזרת, Paid וטיוטה ב-Invoices (WF1 אוסף).\nמעקב ← רק כשהמייל והמספר שייכים זה לזה. צ\'אט ← "מוח השירות" (WF5b). העברה לנציג: המוח פותח משימה בעצמו, כאן לא פותחים שנייה.', [leadToWf3, allProducts, computeOrder, payOrder, checkPayment, trackOrder, serviceBrain], { color: 5 });
const noteStaff = sticky('## 📝 מהצוות\nלוח בקרה (R42), רשימה מטבלה עם שדות מותרים בלבד (ב-Tasks אפשר לסנן Type, ריק = Sales), טיוטת מסמך ידנית (R27, לא להזמנה שבוטלה או זוכתה), שינוי סטטוס הזמנה במעברים מותרים בלבד, ועדכון משימה.\nאישור תשלום ידני (New→Paid) יוצר גם טיוטת מסמך, כמו תשלום מהחנות.', [dashInvoices, listTable, manualDraft, stOrder, stCheck, taskUpdate], { color: 5 });
const noteGuard = sticky('## ❗ גבולות\npayment.confirmed מהדפדפן הוא הדמיה בלבד: מי שיודע מספר הזמנה ומייל יכול לסמן אותה כשולמה. בעסק אמיתי ההודעה מגיעה מספק הסליקה, חתומה, לשרת. לא מהדפדפן.\nמגבלת הקצב נשמרת רק בהרצות אמיתיות. שתי הזמנות באותה שנייה עלולות לקבל אותו ORD: מתאים להדגמה, לא לעומס.\nכל שגיאה חוזרת כ-JSON קצר בעברית, בלי פרטים פנימיים. כשל בשמירה ל-Airtable: 2 ניסיונות, ואז 503 ורשומה ב-ErrorLog.', [checkPayment, writeMarker, rereadOrder, verifyMarker, logPayIssue], { color: 3 });

export default workflow('ai-erp-wf13', "AI-ERP · WF13 API לאפליקציה (חנות, צוות וצ'אט)")
  .add(webPublic)
  .to(checkPublic)
  .to(routePublic
    .onCase(0, respondWeb)
    .onCase(1, leadToWf3.to(leadReply).to(respondWeb))
    .onCase(2, allProducts.to(allCustomers).to(allOrders).to(computeOrder).to(shouldCreate
      .onTrue(needCustomer
        .onTrue(createCustomer.to(createOrder))
        .onFalse(createOrder))
      .onFalse(respondWeb)))
    .onCase(3, payOrder.to(payCustomer).to(payInvoices).to(checkPayment).to(routePayment
      .onCase(0, writeMarker.to(rereadOrder).to(verifyMarker).to(isOurs
        .onTrue(markPaid.to(needDraft
          .onTrue(createDraft.to(replyPaid))
          .onFalse(replyPaid)))
        .onFalse(respondWeb)))
      .onCase(1, logPayIssue.to(payTask).to(replyRejected).to(respondWeb))
      .onCase(2, respondWeb)))
    .onCase(4, trackOrder.to(trackCustomer).to(trackReply).to(respondWeb))
    .onCase(5, serviceBrain.to(chatReply).to(respondWeb)))
  .add(createOrder)
  .to(replyOrder)
  .to(respondWeb)
  .add(replyPaid)
  .to(respondWeb)
  .add(webStaff)
  .to(checkStaff)
  .to(routeStaff
    .onCase(0, respondStaff)
    .onCase(1, dashInvoices.to(dashLeads).to(dashTasks).to(dashOrders).to(dashCompute).to(respondStaff))
    .onCase(2, listTable.to(listFilter).to(respondStaff))
    .onCase(3, draftOrder.to(draftAllowed
      .onTrue(manualDraft.to(replyDraft).to(respondStaff))
      .onFalse(replyClosed.to(respondStaff))))
    .onCase(4, stOrder.to(stCustomer).to(stInvoices).to(stCheck).to(stShouldUpdate
      .onTrue(stUpdate.to(stNeedDraft
        .onTrue(stDraft.to(replyStatus))
        .onFalse(replyStatus)))
      .onFalse(respondStaff)))
    .onCase(5, taskUpdate.to(replyTask).to(respondStaff)))
  .add(replyStatus)
  .to(respondStaff)
  // B6: היציאה האדומה של 11 צמתי הכתיבה ← תשובת 503 בעברית + רשומה ב-ErrorLog
  .add(createCustomer.onError(writeErrorWeb))
  .add(createOrder.onError(writeErrorWeb))
  .add(writeMarker.onError(writeErrorWeb))
  .add(markPaid.onError(writeErrorWeb))
  .add(createDraft.onError(writeErrorWeb))
  .add(logPayIssue.onError(writeErrorWeb))
  .add(payTask.onError(writeErrorWeb))
  .add(writeErrorWeb)
  .to(respondWeb)
  .add(writeErrorWeb)
  .to(logWriteErrorWeb)
  .add(manualDraft.onError(writeErrorStaff))
  .add(stUpdate.onError(writeErrorStaff))
  .add(stDraft.onError(writeErrorStaff))
  .add(taskUpdate.onError(writeErrorStaff))
  .add(writeErrorStaff)
  .to(respondStaff)
  .add(writeErrorStaff)
  .to(logWriteErrorStaff)
  .add(noteMain)
  .add(notePublic)
  .add(noteStaff)
  .add(noteGuard);
