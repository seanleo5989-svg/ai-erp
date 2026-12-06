import { workflow, node, trigger, sticky, ifElse, expr } from '@n8n/workflow-sdk';

const atBase = { __rl: true, mode: 'id', value: '__AT_BASE_ID__', cachedResultName: 'AI-ERP' };
const tInvoices = { __rl: true, mode: 'id', value: '__AT_TABLE_INVOICES__', cachedResultName: 'Invoices' };
const tCustomers = { __rl: true, mode: 'id', value: '__AT_TABLE_CUSTOMERS__', cachedResultName: 'Customers' };
const tOrders = { __rl: true, mode: 'id', value: '__AT_TABLE_ORDERS__', cachedResultName: 'Orders' };
const tProducts = { __rl: true, mode: 'id', value: '__AT_TABLE_PRODUCTS__', cachedResultName: 'Products' };
const atCred = { airtableOAuth2Api: { id: '__N8N_AIRTABLE_CRED_ID__', name: 'Airtable account' } };

const newDraft = trigger({
  type: 'n8n-nodes-base.airtableTrigger',
  version: 1,
  config: {
    name: 'טיוטה חדשה ב-Invoices',
    position: [0, -120],
    parameters: {
      pollTimes: { item: [{ mode: 'everyMinute' }] },
      authentication: 'airtableOAuth2Api',
      baseId: atBase,
      tableId: tInvoices,
      triggerField: 'Created',
      additionalFields: {
        formula: "{Status}='Draft'",
        fields: 'InvoiceId,InvoiceNumber,DocType,CustomerId,OrderId,Description,Amount,Total,IssueDate,PaymentStatus,Status,Created'
      }
    },
    credentials: atCred
  },
  output: [{ id: 'recD1', createdTime: '2026-12-01T17:00:00.000Z', fields: { DocType: 'TaxInvoiceReceipt', CustomerId: 'CUST-0005', OrderId: 'ORD-0002', Status: 'Draft' } }]
});

const manualCheck = trigger({
  type: 'n8n-nodes-base.manualTrigger',
  version: 1,
  config: { name: 'בדיקה ידנית של טיוטות', position: [0, 120] },
  output: [{}]
});

const allDrafts = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'כל הטיוטות',
    position: [220, 120],
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      resource: 'record',
      operation: 'search',
      authentication: 'airtableOAuth2Api',
      base: atBase,
      table: tInvoices,
      filterByFormula: "{Status}='Draft'",
      returnAll: true,
      sort: { property: [{ field: 'Created', direction: 'asc' }] }
    },
    credentials: atCred
  },
  output: [{ id: 'recD1', DocType: 'TaxInvoiceReceipt', CustomerId: 'CUST-0005', OrderId: 'ORD-0002', Status: 'Draft' }]
});

const normalize = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'טיוטה לבדיקה',
    position: [440, 0],
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
__NORMALIZE__
        ]
      }
    }
  },
  output: [{ recordId: 'recD1', InvoiceId: '', InvoiceNumber: '', DocType: 'TaxInvoiceReceipt', CustomerId: 'CUST-0005', OrderId: 'ORD-0002', Description: '', Amount: '', Total: '', IssueDate: '', PaymentStatus: '' }]
});

const allCustomers = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'כל הלקוחות',
    position: [660, 0],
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
      table: tCustomers,
      returnAll: true,
      options: { fields: ['CustomerId', 'Name'] }
    },
    credentials: atCred
  },
  output: [{ id: 'recC5', CustomerId: 'CUST-0005', Name: 'מיכל אברהם' }]
});

const allOrders = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'כל ההזמנות',
    position: [880, 0],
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
      table: tOrders,
      returnAll: true,
      options: { fields: ['OrderId', 'CustomerId', 'ProductId', 'Quantity', 'Total', 'InvoiceId', 'Status', 'Lines'] }
    },
    credentials: atCred
  },
  output: [{ id: 'recO2', OrderId: 'ORD-0002', CustomerId: 'CUST-0005', ProductId: 'PRD-0006', Quantity: 3, Total: 3870 }]
});

const allProducts = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'כל המוצרים',
    position: [1100, 0],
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
      options: { fields: ['ProductId', 'Name'] }
    },
    credentials: atCred
  },
  output: [{ id: 'recP6', ProductId: 'PRD-0006', Name: "מסך 27 אינץ' ELN-View QHD" }]
});

const allInvoices = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'מסמכים קיימים',
    position: [1320, 0],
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
      table: tInvoices,
      filterByFormula: "{Status}!='Draft'",
      returnAll: true,
      options: { fields: ['InvoiceId', 'DocType', 'Status', 'IssueDate', 'OrderId'] }
    },
    credentials: atCred
  },
  output: [{}]
});

const checkRules = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'בדיקת כללים',
    position: [1540, 0],
    parameters: {
      mode: 'runOnceForAllItems',
      language: 'javaScript',
      jsCode: __JSCODE__
    }
  },
  output: [{ recordId: 'recD1', invoiceId: 'DOC-0001', docType: 'TaxInvoiceReceipt', customerId: 'CUST-0005', orderId: 'ORD-0002', orderRecordId: 'recO2', description: "מסך 27 אינץ' ELN-View QHD × 3", Amount: 3279.66, VatRate: 0.18, VatAmount: 590.34, Total: 3870, PaymentStatus: 'Paid', valid: true, reasons: '' }]
});

const isValid = ifElse({
  version: 2.2,
  config: {
    name: 'הטיוטה תקינה?',
    position: [1760, 0],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{ leftValue: expr('{{ $json.valid }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and'
      }
    }
  }
});

const toQueue = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'העברה לתור',
    position: [1980, -120],
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      resource: 'record',
      operation: 'update',
      authentication: 'airtableOAuth2Api',
      base: atBase,
      table: tInvoices,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          id: expr('{{ $json.recordId }}'),
          InvoiceId: expr('{{ $json.invoiceId }}'),
          DocType: expr('{{ $json.docType }}'),
          Description: expr('{{ $json.description }}'),
          Amount: expr('{{ $json.Amount }}'),
          VatRate: expr('{{ $json.VatRate }}'),
          VatAmount: expr('{{ $json.VatAmount }}'),
          Total: expr('{{ $json.Total }}'),
          PaymentStatus: expr('{{ $json.PaymentStatus }}'),
          Status: 'Queued',
          ErrorReason: ''
        },
        matchingColumns: ['id'],
        schema: [
__QUEUE_SCHEMA__
        ]
      },
      options: { typecast: false }
    },
    credentials: atCred
  },
  output: [{ id: 'recD1', fields: { Status: 'Queued' } }]
});

const runQueue = node({
  type: 'n8n-nodes-base.executeWorkflow',
  version: 1.2,
  config: {
    name: 'הפעלת תור ההפקה (WF8)',
    position: [2200, -220],
    executeOnce: true,
    parameters: {
      source: 'database',
      workflowId: { __rl: true, mode: 'id', value: 'CoBmgMrue1hF314M', cachedResultName: 'AI-ERP · WF8 תור הפקה' },
      mode: 'once',
      options: { waitForSubWorkflow: false }
    }
  },
  output: [{}]
});

const hasOrder = node({
  type: 'n8n-nodes-base.filter',
  version: 2.2,
  config: {
    name: 'רק טיוטות עם הזמנה',
    position: [2200, -40],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{ leftValue: expr("{{ $('בדיקת כללים').item.json.orderRecordId }}"), operator: { type: 'string', operation: 'notEmpty', singleValue: true } }],
        combinator: 'and'
      }
    }
  },
  output: [{ id: 'recD1' }]
});

const linkOrder = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'שיוך ההזמנה למסמך',
    position: [2420, -40],
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      resource: 'record',
      operation: 'update',
      authentication: 'airtableOAuth2Api',
      base: atBase,
      table: tOrders,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          id: expr("{{ $('בדיקת כללים').item.json.orderRecordId }}"),
          InvoiceId: expr("{{ $('בדיקת כללים').item.json.invoiceId }}")
        },
        matchingColumns: ['id'],
        schema: [
__ORDER_SCHEMA__
        ]
      },
      options: { typecast: false }
    },
    credentials: atCred
  },
  output: [{ id: 'recO2', fields: { InvoiceId: 'DOC-0001' } }]
});

const reject = node({
  type: 'n8n-nodes-base.airtable',
  version: 2.2,
  config: {
    name: 'דחייה עם סיבה',
    position: [1980, 140],
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      resource: 'record',
      operation: 'update',
      authentication: 'airtableOAuth2Api',
      base: atBase,
      table: tInvoices,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          id: expr('{{ $json.recordId }}'),
          InvoiceId: expr('{{ $json.invoiceId }}'),
          Status: 'Rejected',
          ErrorReason: expr('{{ $json.reasons }}')
        },
        matchingColumns: ['id'],
        schema: [
__REJECT_SCHEMA__
        ]
      },
      options: { typecast: false }
    },
    credentials: atCred
  },
  output: [{ id: 'recD1', fields: { Status: 'Rejected' } }]
});

const noteMain = sticky('## WF1 · אימות מסמכי מס\nטיוטה חדשה (Status = Draft) נבדקת לפני שהיא נכנסת לתור.\nהכללים: סוג מסמך, לקוח קיים, הזמנה של אותו לקוח ובלי מסמך כפול, תאריך לא בעתיד ולא אחורה, מע"מ 18% (17% לפני 2025), תיאור, מזהה DOC.\nתקין: Queued עם מע"מ מחושב, ומפעילים את WF8. לא תקין: Rejected עם הסיבה.\nשליחה מחדש של טיוטה מתוקנת: מחזירים ל-Draft ומריצים "בדיקה ידנית של טיוטות".', [newDraft, manualCheck, allDrafts, normalize, allCustomers, allOrders, allProducts, allInvoices, checkRules, isValid, toQueue, runQueue, hasOrder, linkOrder, reject], { color: 4 });

export default workflow('ai-erp-wf1', 'AI-ERP · WF1 אימות מסמכי מס')
  .add(newDraft)
  .to(normalize)
  .add(manualCheck)
  .to(allDrafts)
  .to(normalize)
  .add(normalize)
  .to(allCustomers)
  .to(allOrders)
  .to(allProducts)
  .to(allInvoices)
  .to(checkRules)
  .to(isValid.onTrue(toQueue).onFalse(reject))
  .add(toQueue)
  .to(runQueue)
  .add(toQueue)
  .to(hasOrder)
  .to(linkOrder)
  .add(noteMain);
