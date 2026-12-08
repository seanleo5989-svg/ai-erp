const test = require('node:test');
const assert = require('node:assert/strict');

const api = require('../app/shared/js/api.js');

const BASE = 'https://demo-shop.app.n8n.cloud/webhook';
const CONFIG = { baseUrl: 'https://YOUR-N8N-INSTANCE.app.n8n.cloud/webhook', paths: { public: 'ai-erp-public', staff: 'ai-erp-staff' }, timeoutMs: 50 };

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), dump: () => m };
}
function reply(status, body) {
  return { status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}
function client(fetchImpl, extra = {}) {
  const storage = extra.storage || memStorage();
  const session = extra.session || memStorage();
  const c = api.createApiClient({ config: CONFIG, storage, session, fetchImpl });
  if (extra.base !== false) c.setBaseUrl(BASE);
  return { c, storage, session };
}

/* ---------- כתובת בסיס ---------- */
test('כתובת בסיס: רק https://<חשבון>.app.n8n.cloud/webhook, וממלא המקום לא נחשב חיבור', () => {
  assert.equal(api.normalizeBaseUrl('https://demo-shop.app.n8n.cloud/webhook/'), BASE);
  assert.equal(api.normalizeBaseUrl(' HTTPS://Demo-Shop.app.n8n.cloud/webhook-test '), 'https://demo-shop.app.n8n.cloud/webhook-test');
  assert.equal(api.normalizeBaseUrl(CONFIG.baseUrl), '');
  assert.equal(api.normalizeBaseUrl('http://demo-shop.app.n8n.cloud/webhook'), '');
  assert.equal(api.normalizeBaseUrl('https://evil.example/webhook'), '');
  assert.equal(api.normalizeBaseUrl('https://demo.app.n8n.cloud.evil.example/webhook'), '');
  assert.equal(api.normalizeBaseUrl('https://demo.app.n8n.cloud/webhook/ai-erp-public'), '');
});

test('בלי כתובת: לא מחובר, ואין שום קריאה לרשת', async () => {
  let calls = 0;
  const { c } = client(async () => { calls += 1; return reply(200, { ok: true }); }, { base: false });
  assert.equal(c.isConfigured(), false);
  const r = await c.publicCall('lead.create', {});
  assert.equal(r.ok, false);
  assert.equal(r.status, 'not_connected');
  assert.equal(calls, 0);
  assert.equal(c.setBaseUrl('https://example.com/x').ok, false);
});

test('הכתובת נשמרת ב-localStorage, קוד הצוות רק ב-sessionStorage', () => {
  const { c, storage, session } = client(async () => reply(200, { ok: true }));
  assert.equal(storage.getItem(api.KEYS.base), BASE);
  assert.equal(c.setStaffKey('short').ok, false);
  assert.equal(c.setStaffKey('has space 123').ok, false);
  assert.equal(c.setStaffKey('k3y-For-Staff-0001').ok, true);
  assert.equal(session.getItem(api.KEYS.staffKey), 'k3y-For-Staff-0001');
  assert.equal([...storage.dump().values()].some((v) => v.includes('k3y-For-Staff')), false);
  c.clearStaffKey();
  assert.equal(c.hasStaffKey(), false);
});

/* ---------- קריאות ---------- */
test('קריאה ציבורית: POST ל-ai-erp-public עם JSON, בלי עוגיות ובלי קוד צוות', async () => {
  let seen;
  const { c } = client(async (url, init) => { seen = { url, init }; return reply(200, { ok: true, status: 'new', message: 'קיבלנו' }); });
  c.setStaffKey('k3y-For-Staff-0001');
  const r = await c.publicCall('lead.create', { name: 'נועה' });
  assert.equal(seen.url, `${BASE}/ai-erp-public`);
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.credentials, 'omit');
  assert.deepEqual(JSON.parse(seen.init.body), { action: 'lead.create', table: 'Leads', payload: { name: 'נועה' } }); // R47
  assert.equal(seen.init.headers['x-aierp-key'], undefined);
  assert.equal(r.ok, true);
  assert.equal(r.status, 'new');
  assert.equal(c.status().reached, true);
});

test('קריאת צוות: בלי קוד לא שולחים. עם קוד: כותרת x-aierp-key ל-ai-erp-staff', async () => {
  const urls = [];
  const { c } = client(async (url, init) => { urls.push([url, init.headers['x-aierp-key']]); return reply(200, { ok: true, asOf: '2026-12-06' }); });
  const none = await c.staffCall('dashboard');
  assert.equal(none.status, 'no_staff_key');
  assert.equal(urls.length, 0);
  c.setStaffKey('k3y-For-Staff-0001');
  const r = await c.staffCall('dashboard');
  assert.equal(r.ok, true);
  assert.deepEqual(urls, [[`${BASE}/ai-erp-staff`, 'k3y-For-Staff-0001']]);
});

test('דחייה עסקית (200 עם ok:false) עוברת כמו שהיא', async () => {
  const { c } = client(async () => reply(200, { ok: false, status: 'rejected', reason: 'amount_mismatch', message: 'הסכום לא תואם' }));
  const r = await c.publicCall('payment.confirmed', {});
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'amount_mismatch');
  assert.equal(r.message, 'הסכום לא תואם');
  assert.equal(r.httpStatus, 200);
});

test('שגיאות HTTP הופכות להודעות בעברית, בלי פרטים טכניים', async () => {
  const cases = [
    [401, 'Authorization is required!', 'staff', 'unauthorized'],
    [403, 'Authorization data is wrong!', 'staff', 'unauthorized'],
    [403, { ok: false, status: 'forbidden', message: 'הבקשה הגיעה ממקור לא מורשה' }, 'public', 'forbidden'],
    [404, { code: 404, message: 'The requested webhook "ai-erp-public" is not registered.' }, 'public', 'not_found'],
    [429, { ok: false, status: 'rate_limited', message: 'יותר מדי בקשות' }, 'public', 'rate_limited'],
    [400, { ok: false, status: 'invalid', message: 'חלק מהפרטים חסרים: מייל' }, 'public', 'invalid'],
    [503, { ok: false, status: 'unavailable', message: 'הצ\'אט לא זמין כרגע' }, 'public', 'unavailable'],
    [500, { message: 'Error in workflow: TypeError at node X' }, 'public', 'server'],
    [200, '<html>not json</html>', 'public', 'bad_response'],
  ];
  for (const [code, body, kind, expected] of cases) {
    const { c } = client(async () => reply(code, body));
    if (kind === 'staff') c.setStaffKey('k3y-For-Staff-0001');
    const r = await (kind === 'staff' ? c.staffCall('dashboard') : c.publicCall('chat', {}));
    assert.equal(r.status, expected, `HTTP ${code}`);
    assert.equal(r.ok, false);
    assert.match(r.message, /[֐-׿]/u, `הודעה בעברית ל-${code}`);
    assert.equal(/TypeError|webhook|Authorization/u.test(r.message), false, `בלי פרטים פנימיים ב-${code}`);
  }
  const { c } = client(async () => reply(400, { ok: false, status: 'invalid', message: 'חלק מהפרטים חסרים: מייל' }));
  assert.equal((await c.publicCall('lead.create', {})).message, 'חלק מהפרטים חסרים: מייל');
});

test('רשת שנפלה ומגבלת זמן', async () => {
  const net = client(async () => { throw new TypeError('Failed to fetch'); }).c;
  const r1 = await net.publicCall('chat', {});
  assert.equal(r1.status, 'network');
  assert.equal(net.status().reached, false);

  let aborted = false;
  const slow = client((url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => { aborted = true; const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
  })).c;
  const t0 = Date.now();
  const r2 = await slow.publicCall('chat', {});
  assert.equal(r2.status, 'timeout');
  assert.equal(aborted, true);
  assert.ok(Date.now() - t0 < 1000);
});

test('לצ\'אט מגבלת זמן משלו (chatTimeoutMs), לשאר הפעולות המגבלה הרגילה', async () => {
  const hang = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
  });
  const c = api.createApiClient({ config: { ...CONFIG, timeoutMs: 40, chatTimeoutMs: 400 }, storage: memStorage(), session: memStorage(), fetchImpl: hang });
  c.setBaseUrl(BASE);
  let t0 = Date.now();
  assert.equal((await c.publicCall('lead.create', {})).status, 'timeout');
  const quick = Date.now() - t0;
  t0 = Date.now();
  assert.equal((await c.publicCall('chat', {})).status, 'timeout');
  const chat = Date.now() - t0;
  assert.ok(quick < 300, `quick=${quick}`);
  assert.ok(chat >= 350, `chat=${chat}`);
});

test('מזהה שיחה לצ\'אט: קבוע ללשונית, בתבנית ש-WF13 מקבל, בלי קידומת', () => {
  const { c } = client(async () => reply(200, { ok: true }));
  const id = c.chatSessionId();
  assert.match(id, /^[A-Za-z0-9_-]{8,64}$/u);
  assert.equal(id.startsWith('web:'), false);
  assert.equal(c.chatSessionId(), id);
});

/* ---------- סנכרון הזמנות ---------- */
const CUSTOMER = { id: 'CUST-0021', name: 'נועה לוי', email: 'noa.levi@example.com', phone: '050-123-4567', city: 'חיפה' };
function order(extra = {}) {
  return {
    id: 'SE-10247', customerId: 'CUST-0021', total: 2048,
    lines: [{ sku: 'SE-LT-1002', qty: 1, price: 1999, name: 'x' }, { sku: 'SE-AU-3001', qty: 1, price: 49, name: 'y' }],
    delivery: { method: 'courier', city: 'חיפה', street: 'הנמל 1' },
    payment: { method: 'card', status: 'pending', installments: 3, txId: null, ref: null },
    ...extra,
  };
}

test('מבנה order.create ו-payment.confirmed לפי החוזה', () => {
  assert.deepEqual(api.buildOrderPayload(order(), CUSTOMER), {
    storeOrderId: 'SE-10247',
    customer: { name: 'נועה לוי', email: 'noa.levi@example.com', phone: '050-123-4567', company: '', city: 'חיפה' },
    lines: [{ sku: 'SE-LT-1002', qty: 1 }, { sku: 'SE-AU-3001', qty: 1 }],
    shipping: { method: 'courier' },
  });
  assert.equal(api.buildPaymentPayload(order(), CUSTOMER, 'ORD-0017'), null, 'לא שולחים אישור לתשלום שלא הושלם');
  const paid = order({ payment: { method: 'card', status: 'paid', installments: 3, txId: 'TX-ab12cd34', ref: 'SIM-123' } });
  assert.deepEqual(api.buildPaymentPayload(paid, CUSTOMER, 'ORD-0017'), {
    orderId: 'ORD-0017', email: 'noa.levi@example.com', txId: 'TX-ab12cd34', amount: 2048, currency: 'ILS', method: 'card', installments: 3, providerRef: 'SIM-123', provider: 'sim',
  });
  const bank = order({ payment: { method: 'bank', status: 'paid', installments: 1, txId: 'BANK-1', ref: 'x' } });
  assert.equal(api.buildPaymentPayload(bank, CUSTOMER, 'ORD-0017'), null, 'העברה בנקאית לא עוברת דרך הספק המדומה');
  assert.equal(api.buildPaymentPayload(paid, CUSTOMER, 'SE-10247'), null);
});

function syncSetup(responses, current) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body.action);
    const next = responses[body.action].shift();
    return typeof next === 'function' ? next() : reply(next[0], next[1]);
  };
  const storage = memStorage();
  const { c } = client(fetchImpl, { storage });
  const state = { order: current };
  const sync = api.createStoreSync({ api: c, storage, getOrder: (id) => (id === state.order.id ? { order: state.order, customer: CUSTOMER } : null) });
  return { sync, calls, state, storage, c };
}

test('סנכרון: הזמנה נקלטת (ORD), ואחרי תשלום בהדמיה נשלח payment.confirmed פעם אחת', async () => {
  const { sync, calls, state } = syncSetup({
    'order.create': [[200, { ok: true, status: 'created', orderId: 'ORD-0017', total: 2048 }]],
    'payment.confirmed': [[200, { ok: true, status: 'paid', orderId: 'ORD-0017', invoiceDraftId: 'recX' }]],
  }, order());
  assert.equal(sync.track('SE-10247').state, 'pending');
  let e = await sync.syncOrder('SE-10247');
  assert.equal(e.state, 'synced');
  assert.equal(e.orderId, 'ORD-0017');
  assert.equal(api.describeSync(e, state.order).kind, 'ok');
  await sync.syncPending();
  assert.deepEqual(calls, ['order.create'], 'בלי תשלום מושלם לא שולחים אישור');

  state.order = order({ payment: { method: 'card', status: 'paid', installments: 3, txId: 'TX-ab12cd34', ref: 'SIM-1' } });
  const [done] = await sync.syncPending();
  assert.equal(done.state, 'paid');
  await sync.syncPending();
  await sync.syncOrder('SE-10247');
  assert.deepEqual(calls, ['order.create', 'payment.confirmed']);
  assert.match(api.describeSync(done, state.order).text, /ORD-0017/u);
});

test('סנכרון: תקלת רשת נשמרת לניסיון חוזר, ודחייה עסקית לא נשלחת שוב', async () => {
  const { sync, calls } = syncSetup({
    'order.create': [() => { throw new TypeError('Failed to fetch'); }, [200, { ok: false, status: 'rejected', reason: 'unknown_sku', message: 'דגם לא מוכר' }]],
    'payment.confirmed': [],
  }, order());
  sync.track('SE-10247');
  const first = await sync.syncOrder('SE-10247');
  assert.equal(first.state, 'retry');
  assert.equal(api.describeSync(first).kind, 'warn');
  const second = await sync.syncOrder('SE-10247');
  assert.equal(second.state, 'rejected');
  assert.match(api.describeSync(second).text, /דגם לא מוכר/u);
  await sync.syncPending();
  assert.deepEqual(calls, ['order.create', 'order.create']);
});

test('סנכרון: תשלום שנדחה (סכום לא תואם) מוצג עם הודעת השרת, בלי ניסיון נוסף', async () => {
  const paid = order({ payment: { method: 'bit', status: 'paid', installments: 1, txId: 'TX-zz99yy88', ref: 'SIM-2' } });
  const { sync, calls } = syncSetup({
    'order.create': [[200, { ok: true, status: 'existing', orderId: 'ORD-0018', total: 2100 }]],
    'payment.confirmed': [[200, { ok: false, status: 'rejected', reason: 'amount_mismatch', orderId: 'ORD-0018', message: 'הסכום ששולם לא תואם לסכום ההזמנה. הצוות יבדוק ויחזור אליך' }]],
  }, paid);
  sync.track('SE-10247');
  const e = await sync.syncOrder('SE-10247');
  assert.equal(e.state, 'pay_rejected');
  assert.equal(e.serverTotal, 2100);
  assert.match(api.describeSync(e, paid).text, /הצוות יבדוק/u);
  await sync.syncPending();
  assert.deepEqual(calls, ['order.create', 'payment.confirmed']);
});

test('סנכרון: במצב הדגמה לא נרשם כלום, ושתי קריאות במקביל לאותה הזמנה = בקשה אחת', async () => {
  const storage = memStorage();
  const offline = api.createApiClient({ config: CONFIG, storage, session: memStorage(), fetchImpl: async () => reply(200, { ok: true }) });
  const s0 = api.createStoreSync({ api: offline, storage, getOrder: () => ({ order: order(), customer: CUSTOMER }) });
  assert.equal(s0.track('SE-10247'), null);
  assert.equal(storage.getItem(api.KEYS.ledger), null);

  let release;
  const gate = new Promise((r) => { release = r; });
  const { sync, calls } = syncSetup({
    'order.create': [async () => { await gate; return reply(200, { ok: true, status: 'created', orderId: 'ORD-0019', total: 2048 }); }],
    'payment.confirmed': [],
  }, order());
  sync.track('SE-10247');
  const a = sync.syncOrder('SE-10247');
  const b = sync.syncOrder('SE-10247');
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.orderId, 'ORD-0019');
  assert.equal(rb.orderId, 'ORD-0019');
  assert.deepEqual(calls, ['order.create']);
});

/* ---------- טקסט התשובה בצ'אט באתר ---------- */
test('צ\'אט באתר: שורת המקור של טלגרם לא מוצגת ללקוח, והתשובה עצמה נשארת', () => {
  assert.equal(api.webChatText('משלוח לחיפה לוקח 2–4 ימי עסקים.\n\n📄 לפי: משלוחים'), 'משלוח לחיפה לוקח 2–4 ימי עסקים.');
  assert.equal(api.webChatText('יש לנו LG OLED evo C5 ב-9,990 ₪.\nאיזה גודל מתאים לכם?\n\n📦 לפי: קטלוג המוצרים'), 'יש לנו LG OLED evo C5 ב-9,990 ₪.\nאיזה גודל מתאים לכם?');
  assert.equal(api.webChatText('Delivery takes 2–4 business days.\n\n📄 Source: Shipping'), 'Delivery takes 2–4 business days.');
  // ה-AI הוסיף שורת מקור משלו, והקוד הוסיף עוד אחת: שתיהן יורדות
  assert.equal(api.webChatText('אפשר להחזיר תוך 14 יום.\n📄 לפי: החזרות\n\n📄 לפי: החזרות וביטולים'), 'אפשר להחזיר תוך 14 יום.');
});

test('צ\'אט באתר: 📄 באמצע התשובה, או בלי "לפי:", לא נמחק', () => {
  const mid = 'החשבונית 📄 לפי: מספר הזמנה נשלחת במייל.\nעוד משהו?';
  assert.equal(api.webChatText(mid), mid);
  assert.equal(api.webChatText('המסמך מצורף 📄'), 'המסמך מצורף 📄');
  assert.equal(api.webChatText('שלחנו את החשבונית 📄 לפי: המייל שלכם'), 'שלחנו את החשבונית 📄 לפי: המייל שלכם');
  assert.equal(api.webChatText('אין לי מידע מדויק על זה. להעביר לנציג?'), 'אין לי מידע מדויק על זה. להעביר לנציג?');
});

test('צ\'אט באתר: /human של טלגרם הופך לכפתור "נציג אנושי"', () => {
  assert.equal(api.webChatText('אפשר לנסות שוב, או לכתוב /human לנציג.'), 'אפשר לנסות שוב, או ללחוץ על "נציג אנושי" בראש החלון.');
  assert.equal(api.webChatText('לנציג אנושי כותבים /human בכל שלב.'), 'לנציג אנושי לוחצים על "נציג אנושי" בראש החלון.');
  assert.equal(api.webChatText('Please try again, or type /human for an agent.'), 'Please try again, or press "נציג אנושי" at the top of the chat.');
  assert.equal(api.webChatText(null), '');
});

test('R47: כל כתיבה נשלחת עם table שמתאים לפעולה; קריאה וצ׳אט בלי table', async () => {
  const bodies = [];
  const { c } = client(async (url, init) => { bodies.push(JSON.parse(init.body)); return reply(200, { ok: true, status: 'ok', message: '' }); });
  c.setStaffKey('k3y-For-Staff-0001');
  await c.publicCall('order.create', {});
  await c.publicCall('payment.confirmed', {});
  await c.staffCall('invoice.draft', {});
  await c.staffCall('order.status', {});
  await c.staffCall('task.update', {});
  await c.publicCall('chat', {});
  await c.publicCall('order.track', {});
  await c.staffCall('dashboard');
  assert.deepEqual(bodies.map((b) => b.table), ['Orders', 'Orders', 'Invoices', 'Orders', 'Tasks', undefined, undefined, undefined]);
});

test('R47: תשובת 400 wrong_table נשמרת עם ההודעה בעברית מהשרת', async () => {
  const { c } = client(async () => reply(400, { ok: false, status: 'wrong_table', message: 'הטבלה לא מתאימה לפעולה: lead.create כותבת ל-Leads' }));
  const r = await c.publicCall('lead.create', {});
  assert.equal(r.ok, false);
  assert.equal(r.status, 'wrong_table');
  assert.match(r.message, /Leads/u);
});
