'use strict';
// בדיקות ללוגיקה של מערכת הצוות (app/crm/crm-core.js): כרטיסי לוח הבקרה, מסמכים וקבלות, ליד ידני לשרת.
const test = require('node:test');
const assert = require('node:assert/strict');

const CC = require('../app/crm/crm-core.js');
const LC = require('../app/shared/js/leads-core.js');
const { load, run, hook } = require('./wf13-harness');

const STATUSES = LC.STATUSES;

/* ---------- לוח בקרה ---------- */

test('openInvoices: only positive documents of orders still waiting for payment', () => {
  const orders = [
    { id: 'A', payment: { status: 'pending' }, documents: [{ amount: 100.1 }, { amount: 50.2 }] },
    { id: 'B', payment: { status: 'paid' }, documents: [{ amount: 999 }] },
    { id: 'C', payment: { status: 'pending' }, documents: [{ amount: -40 }, { amount: 'x' }] },
    { id: 'D', payment: { status: 'pending' } },
    null,
    { id: 'E' },
  ];
  assert.deepEqual(CC.openInvoices(orders), { count: 2, total: 150.3 });
  assert.deepEqual(CC.openInvoices(null), { count: 0, total: 0 });
});

test('leadRows: known statuses in order (also 0), then unknown server keys with a count', () => {
  const r = CC.leadRows({ New: 3, Won: 1, 'ללא': 2, Weird: 0, Bad: -1 }, STATUSES);
  assert.deepEqual(r.rows.map((x) => x.status), STATUSES.concat(['ללא']));
  assert.equal(r.rows.find((x) => x.status === 'New').count, 3);
  assert.equal(r.rows.find((x) => x.status === 'Lost').count, 0);
  assert.equal(r.total, 6);
  assert.deepEqual(CC.leadRows(null, STATUSES).total, 0);
});

const SERVER = {
  ok: true,
  revenueMonth: 1234,
  invoices: { unpaid: { count: 4, total: 5120.456 }, inProgress: 1, rejected: 0 },
  leadsByStatus: { New: 5, Contacted: 2, 'ללא': 1 },
};
const LOCAL = {
  orders: [{ id: 'A', payment: { status: 'pending' }, documents: [{ amount: 10 }] }],
  leadCounts: { New: 1, Contacted: 0, Replied: 0, Won: 0, Lost: 0, Duplicate: 0 },
};

test('dashCards: connected with a valid server answer uses the server numbers', () => {
  const c = CC.dashCards({ connected: true, server: SERVER, local: LOCAL, statuses: STATUSES });
  assert.deepEqual(c.invoices, { source: 'server', count: 4, total: 5120.46 });
  assert.equal(c.leads.source, 'server');
  assert.equal(c.leads.total, 8);
  assert.equal(c.leads.rows.find((x) => x.status === 'ללא').count, 1);
});

test('dashCards: not connected, no answer or a broken answer falls back to the local data, never invented numbers', () => {
  const local = { source: 'demo', count: 1, total: 10 };
  assert.deepEqual(CC.dashCards({ connected: false, server: SERVER, local: LOCAL, statuses: STATUSES }).invoices, local, 'server data is ignored without a connection');
  assert.deepEqual(CC.dashCards({ connected: true, server: null, local: LOCAL, statuses: STATUSES }).invoices, local);
  assert.deepEqual(CC.dashCards({ connected: true, server: { ok: false, status: 'forbidden' }, local: LOCAL, statuses: STATUSES }).invoices, local);
  const broken = [
    { ...SERVER, invoices: { unpaid: { count: '4', total: 1 } } },
    { ...SERVER, invoices: { unpaid: { count: 1.5, total: 1 } } },
    { ...SERVER, invoices: { unpaid: { count: 1, total: Number.NaN } } },
    { ...SERVER, invoices: { unpaid: { count: 1, total: -5 } } },
    { ...SERVER, invoices: {} },
  ];
  broken.forEach((s) => assert.equal(CC.dashCards({ connected: true, server: s, local: LOCAL, statuses: STATUSES }).invoices.source, 'demo', JSON.stringify(s.invoices)));
  const leads = CC.dashCards({ connected: true, server: { ...SERVER, leadsByStatus: { New: 'many' } }, local: LOCAL, statuses: STATUSES }).leads;
  assert.equal(leads.source, 'demo');
  assert.equal(leads.total, 1);
});

test('dashCards: each card picks its source on its own (partial server answer)', () => {
  const c = CC.dashCards({ connected: true, server: { ok: true, leadsByStatus: { New: 2 } }, local: LOCAL, statuses: STATUSES });
  assert.equal(c.invoices.source, 'demo');
  assert.equal(c.leads.source, 'server');
  assert.equal(c.leads.total, 2);
});

/* ---------- מסמכים וקבלות ---------- */

test('document types: Hebrew labels and server keys map both ways', () => {
  assert.equal(CC.docTypeKey('חשבונית מס-קבלה'), 'TaxInvoiceReceipt');
  assert.equal(CC.docTypeKey('חשבונית זיכוי'), 'CreditNote');
  assert.equal(CC.docTypeKey('TaxInvoice'), 'TaxInvoice');
  assert.equal(CC.docTypeKey('משהו אחר'), 'משהו אחר');
  assert.equal(CC.docTypeLabel('Receipt'), 'קבלה');
  assert.equal(CC.docTypeLabel('Unknown'), 'Unknown');
});

test('document status: local from the order payment, server from Status then PaymentStatus', () => {
  assert.equal(CC.localDocStatus('paid'), 'paid');
  assert.equal(CC.localDocStatus('pending'), 'unpaid');
  assert.equal(CC.localDocStatus('refunded'), 'credited');
  assert.equal(CC.localDocStatus('cancelled'), 'issued');
  assert.equal(CC.localDocStatus(undefined), 'issued');
  assert.equal(CC.serverDocStatus({ Status: 'Queued' }), 'processing');
  assert.equal(CC.serverDocStatus({ Status: 'Draft' }), 'processing');
  assert.equal(CC.serverDocStatus({ Status: 'Error' }), 'failed');
  assert.equal(CC.serverDocStatus({ Status: 'Rejected', PaymentStatus: 'Paid' }), 'failed');
  assert.equal(CC.serverDocStatus({ Status: 'Issued', PaymentStatus: 'Paid' }), 'paid');
  assert.equal(CC.serverDocStatus({ Status: 'Issued', PaymentStatus: 'Unpaid' }), 'unpaid');
  assert.equal(CC.serverDocStatus({ Status: 'Issued' }), 'issued');
  assert.equal(CC.serverDocStatus({}), 'unknown');
  assert.equal(CC.serverDocStatus(null), 'unknown');
  Object.values(CC.DOC_STATUS).forEach((s) => assert.ok(s.label && ['ok', 'warn', 'bad', 'idle', 'info'].includes(s.kind)));
});

const LOCAL_DOCS = [
  { number: 'INV-2026-0012', type: 'חשבונית מס-קבלה', orderId: 'ORD-1001', customerId: 'CUST-0001', amount: 500 },
  { number: 'INV-2026-0013', type: 'חשבונית מס', orderId: 'ORD-1002', customerId: 'CUST-0003', amount: 900 },
  { number: 'CRN-2026-0002', type: 'חשבונית זיכוי', orderId: 'ORD-1003', customerId: 'CUST-0002', amount: -120 },
];
const PAY = { 'ORD-1001': 'paid', 'ORD-1002': 'pending', 'ORD-1003': 'refunded' };
const NAMES = { 'CUST-0001': 'נועה לוי', 'CUST-0002': 'יוסי מזרחי', 'CUST-0003': 'דנה כהן' };

test('filterDocs: search (number, order, customer name, no nikud), type and status together', () => {
  const rows = CC.localDocRows(LOCAL_DOCS, (id) => PAY[id], (id) => NAMES[id]);
  assert.deepEqual(rows.map((r) => r.status), ['paid', 'unpaid', 'credited']);
  assert.deepEqual(rows.map((r) => r.typeKey), ['TaxInvoiceReceipt', 'TaxInvoice', 'CreditNote']);
  const numbers = (list) => list.map((r) => r.src.number);
  assert.deepEqual(numbers(CC.filterDocs(rows, {})), numbers(rows));
  assert.deepEqual(numbers(CC.filterDocs(rows, { q: 'inv-2026-0013' })), ['INV-2026-0013']);
  assert.deepEqual(numbers(CC.filterDocs(rows, { q: '  דָּנָה   כהן ' })), ['INV-2026-0013'], 'nikud and extra spaces do not matter');
  assert.deepEqual(numbers(CC.filterDocs(rows, { q: 'ORD-1003' })), ['CRN-2026-0002']);
  assert.deepEqual(numbers(CC.filterDocs(rows, { type: 'CreditNote' })), ['CRN-2026-0002']);
  assert.deepEqual(numbers(CC.filterDocs(rows, { status: 'unpaid' })), ['INV-2026-0013']);
  assert.deepEqual(numbers(CC.filterDocs(rows, { status: 'unpaid', type: 'TaxInvoiceReceipt' })), []);
  assert.deepEqual(CC.filterDocs(null, { q: 'x' }), []);
});

test('server rows: same filters, bad rows skipped', () => {
  const rows = CC.serverDocRows([
    { InvoiceNumber: 'SE-INV-0001', DocType: 'TaxInvoiceReceipt', OrderId: 'ORD-2001', CustomerId: 'CUST-0100', Status: 'Issued', PaymentStatus: 'Paid' },
    { InvoiceNumber: 'SE-INV-0002', DocType: 'TaxInvoice', OrderId: 'ORD-2002', CustomerId: 'CUST-0101', Status: 'Issued', PaymentStatus: 'Unpaid' },
    { InvoiceNumber: '', DocType: 'Receipt', OrderId: 'ORD-2003', Status: 'Queued' },
    'junk',
    null,
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(CC.filterDocs(rows, { status: 'unpaid' }).map((r) => r.src.InvoiceNumber), ['SE-INV-0002']);
  assert.deepEqual(CC.filterDocs(rows, { type: 'Receipt' }).map((r) => r.src.OrderId), ['ORD-2003']);
  assert.deepEqual(CC.filterDocs(rows, { q: 'cust-0100' }).map((r) => r.src.InvoiceNumber), ['SE-INV-0001']);
});

test('filter options: base types always, statuses that exist, the current choice is never lost', () => {
  const rows = CC.localDocRows(LOCAL_DOCS.slice(0, 1), (id) => PAY[id], () => '');
  assert.deepEqual(CC.typeOptions(rows, '').map((o) => o.value), ['TaxInvoiceReceipt', 'TaxInvoice', 'CreditNote']);
  assert.deepEqual(CC.typeOptions(rows.concat([{ typeKey: 'Receipt' }]), '').map((o) => o.label), ['חשבונית מס-קבלה', 'חשבונית מס', 'חשבונית זיכוי', 'קבלה']);
  assert.deepEqual(CC.statusOptions(rows, '').map((o) => o.value), ['paid']);
  assert.deepEqual(CC.statusOptions(rows, 'unpaid').map((o) => o.value), ['paid', 'unpaid'], 'a choice from the dashboard link stays visible');
  assert.deepEqual(CC.statusOptions(rows, 'nonsense').map((o) => o.value), ['paid'], 'unknown values are not offered');
});

/* ---------- ליד ידני לשרת ---------- */

const CHECK = load('wf13-public-check.js');
const serverCheck = (payload) => run(CHECK, { input: hook({ action: 'lead.create', payload }), staticData: {} })[0];

test('leadForServer: normalised payload that the real server check (wf13-public-check.js) accepts', () => {
  const r = CC.leadForServer({ Name: '  דנה  כהן ', Email: ' Dana@Example.COM ', Phone: '050-123-4567', Company: ' סטודיו ', Interest: 'מחשב נייד לעבודה' }, LC);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.payload, { name: 'דנה כהן', email: 'dana@example.com', phone: '+972501234567', company: 'סטודיו', interest: 'מחשב נייד לעבודה' });
  const s = serverCheck(r.payload);
  assert.equal(s.route, 'lead.create', JSON.stringify(s.response));
  assert.equal(s.payload.Source, 'App');
  const minimal = CC.leadForServer({ Name: 'דן', Email: 'dan@example.co.il', Interest: 'אב' });
  assert.equal(minimal.ok, true, 'works without passing the core (loads leads-core itself)');
  assert.equal(serverCheck(minimal.payload).route, 'lead.create');
});

test('leadForServer: rejects what the server would reject, with errors on the right fields', () => {
  const bad = CC.leadForServer({ Name: 'ד', Email: 'x@y', Phone: '12', Interest: '' }, LC);
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['Email', 'Interest', 'Name', 'Phone']);
  assert.equal(CC.leadForServer({ Name: 'דנה', Email: 'a"b@example.com', Interest: 'אב' }, LC).errors.Email !== undefined, true, 'quote in email');
  assert.equal(CC.leadForServer({ Name: 'דנה', Email: `${'a'.repeat(110)}@example.com`, Interest: 'אב' }, LC).errors.Email !== undefined, true, 'over 120');
  assert.ok(CC.leadForServer({ Name: 'דנה', Email: 'd@example.com', Company: 'c'.repeat(81), Interest: 'אב' }, LC).errors.Company);
  assert.ok(CC.leadForServer({ Name: 'דנה', Email: 'd@example.com', Interest: 'x'.repeat(301) }, LC).errors.Interest);
  assert.ok(CC.leadForServer({ Name: 'דנה', Email: 'd@example.com', Interest: 'א' }, LC).errors.Interest, 'interest is required by the server (2+)');
  assert.equal(CC.leadForServer(null, LC).ok, false);
});

test('leadServerResult: clear Hebrew for new, duplicate, refused and unknown outcomes', () => {
  const created = CC.leadServerResult({ ok: true, status: 'new' });
  assert.equal(created.ok, true);
  assert.equal(created.kind, 'ok');
  assert.match(created.text, /ליד חדש/u);
  const dup = CC.leadServerResult({ ok: true, status: 'duplicate' });
  assert.equal(dup.ok, true);
  assert.match(dup.text, /כפול/u);
  const invalid = CC.leadServerResult({ ok: false, status: 'invalid', message: 'חלק מהפרטים חסרים או לא תקינים: מייל תקין.' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.kind, 'bad');
  assert.match(invalid.text, /^הליד לא נשמר בשרת: חלק מהפרטים חסרים או לא תקינים: מייל תקין\. הפרטים נשארו בטופס/u);
  assert.equal(CC.leadServerResult({ ok: false, status: 'rate_limited' }).kind, 'bad');
  assert.equal(CC.leadServerResult({ ok: false, status: 'network' }).kind, 'bad');
  ['timeout', 'server', 'bad_response'].forEach((status) => {
    const r = CC.leadServerResult({ ok: false, status });
    assert.equal(r.kind, 'warn', status);
    assert.match(r.text, /לא ברור/u);
  });
  assert.equal(CC.leadServerResult({ ok: true, status: 'something' }).kind, 'warn', 'ok without a known status is not called a success');
  assert.equal(CC.leadServerResult(null).kind, 'bad');
});
