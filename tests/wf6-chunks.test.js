// בדיקות מקומיות לחלוקת מסמכי המדיניות ב-WF6. מריצות את workflows/src/wf6-chunks.js בלי n8n.
// הרצה:  node --test --test-isolation=none "tests/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CODE = fs.readFileSync(path.join(ROOT, 'workflows', 'src', 'wf6-chunks.js'), 'utf8');
const RAG = path.join(ROOT, 'docs', 'rag');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const SETTINGS = { qdrantUrl: ' https://example-cluster.eu-central-1-0.aws.cloud.qdrant.io:6333/ ' };

// כך טופס n8n מעביר קבצים: פריט אחד, וכל קובץ בשדה בינארי משלו (docs_0, docs_1…)
async function run(files, settings = SETTINGS) {
  const binary = {};
  const buffers = {};
  files.forEach((f, i) => {
    const key = 'docs_' + i;
    binary[key] = { fileName: f.name, mimeType: 'text/markdown' };
    buffers[key] = Buffer.isBuffer(f.text) ? f.text : Buffer.from(f.text, 'utf8');
  });
  const item = { json: settings, binary };
  const $input = { first: () => item, all: () => [item] };
  const ctx = { helpers: { getBinaryDataBuffer: async (index, key) => buffers[key] } };
  const out = await new AsyncFunction('$input', '$execution', CODE).call(ctx, $input, { id: '901' });
  return out.map((i) => i.json);
}

const doc = (id, body, extra = '') => `---\nid: ${id}\ntitle: כותרת ${id}\nsource: מקור: בדיקה\nupdated: 2026-12-05\n${extra}---\n\n# כותרת ${id}\n\n${body}\n`;
const realDocs = () => fs.readdirSync(RAG).filter((f) => f.endsWith('.md')).map((name) => ({ name, text: fs.readFileSync(path.join(RAG, name), 'utf8') }));

test('כל מסמכי docs/rag: README מדולג, כל ## הוא קטע, ולכל קטע מסמך וכותרת', async () => {
  const files = realDocs();
  const out = await run(files);
  const ids = [...new Set(out.map((c) => c.docId))];
  assert.equal(ids.length, files.filter((f) => f.name.toLowerCase() !== 'readme.md').length);
  assert.ok(ids.every((id) => /^POL-[A-Z]+$/.test(id)));
  // מספר הקטעים = כותרות ## בכל המסמכים (בלי README), ועוד פסקת פתיחה לפני ה-## הראשון, אם יש
  const policies = files.filter((f) => f.name.toLowerCase() !== 'readme.md');
  const intro = (f) => f.text.split(/^---$/m)[2].split(/^## /m)[0].split('\n').some((l) => l.trim() && !l.startsWith('# '));
  const expected = policies.reduce((n, f) => n + (f.text.match(/^## /gm) || []).length + (intro(f) ? 1 : 0), 0);
  assert.equal(out.length, expected);
  // פסקאות הפתיחה של החזרות ואחריות הן עובדות, ולכן קטע בשם המסמך
  assert.ok(out.some((c) => c.docId === 'POL-RETURNS' && c.heading === 'החזרות וביטולים' && /גם אם המוצר תקין/.test(c.text)));
  assert.ok(out.some((c) => c.docId === 'POL-WARRANTY' && c.heading === 'אחריות' && /מיום הרכישה/.test(c.text)));
  for (const c of out) {
    assert.ok(c.text.startsWith(c.heading + '\n'), c.heading);
    assert.ok(c.text.length > c.heading.length + 1);
    assert.equal(c.runId, '901');
    assert.equal(c.qdrantUrl, 'https://example-cluster.eu-central-1-0.aws.cloud.qdrant.io:6333'); // בלי רווחים ובלי / בסוף
    assert.match(c.updated, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(c.text.length < 1200, `קטע ארוך מדי ב-${c.file}: ${c.heading}`);
  }
  const free = out.find((c) => c.docId === 'POL-SHIPPING' && c.heading.includes('משלוח חינם'));
  assert.ok(free, 'קטע המשלוח החינם קיים');
  assert.match(free.text, /499/);
});

test('השעות המאושרות נמצאות בקטע של POL-CONTACT', async () => {
  const out = await run(realDocs());
  const hours = out.find((c) => c.docId === 'POL-CONTACT' && c.heading.startsWith('שעות פעילות'));
  assert.ok(hours);
  assert.match(hours.text, /09:00–18:00/);
});

test('כתובת Qdrant חסרה, או נשארה הדוגמה: עוצר לפני embeddings', async () => {
  const files = [{ name: '01-a.md', text: doc('POL-A', '## א: ב\nתוכן') }];
  await assert.rejects(run(files, { ...SETTINGS, qdrantUrl: '' }), /חסרה כתובת Qdrant/);
  await assert.rejects(run(files, { ...SETTINGS, qdrantUrl: 'https://PASTE-YOUR-CLUSTER-URL:6333' }), /חסרה כתובת Qdrant/);
  await assert.rejects(run(files, { ...SETTINGS, qdrantUrl: 'http://example.cloud.qdrant.io:6333' }), /חסרה כתובת Qdrant/);
});

test('בלי קבצים, רק README, או קובץ שאינו md: עוצר עם הסבר', async () => {
  await assert.rejects(run([]), /לא הועלו קבצים/);
  await assert.rejects(run([{ name: 'README.md', text: '# readme' }]), /לא נמצא אף מסמך/);
  await assert.rejects(run([{ name: 'policy.pdf', text: 'x' }]), /אינו קובץ Markdown/);
});

test('כותרת חסרה, מזהה לא תקין, תאריך לא תקין או מזהה כפול: עוצר ומציין את הקובץ', async () => {
  await assert.rejects(run([{ name: 'a.md', text: '# בלי כותרת\n## א\nב' }]), /a\.md.*front matter/);
  await assert.rejects(run([{ name: 'b.md', text: doc('policy-x', '## א\nב') }]), /b\.md.*POL-XXX/);
  await assert.rejects(run([{ name: 'c.md', text: doc('POL-C', '## א\nב').replace('2026-12-05', '05.12.2026') }]), /c\.md.*updated/);
  await assert.rejects(
    run([{ name: 'd1.md', text: doc('POL-D', '## א\nב') }, { name: 'd2.md', text: doc('POL-D', '## ג\nד') }]),
    /POL-D.*d1\.md.*d2\.md/,
  );
});

test('BOM ו-CRLF מ-Windows, טקסט לפני ה-## הראשון, וכותרת ריקה', async () => {
  const text = '\uFEFF' + doc('POL-W', 'פסקת פתיחה.\n\n## חלק: ריק\n\n## חלק: מלא\nשורה אחת\nשורה שתיים').replace(/\n/g, '\r\n');
  const out = await run([{ name: '05-w.md', text }]);
  assert.deepEqual(out.map((c) => c.heading), ['כותרת POL-W', 'חלק: מלא']);
  assert.equal(out[0].text, 'כותרת POL-W\nפסקת פתיחה.');
  assert.equal(out[1].text, 'חלק: מלא\nשורה אחת\nשורה שתיים');
  assert.deepEqual(out.map((c) => c.section), [1, 2]);
});

test('יותר מ-150 קטעים או קובץ גדול מ-50KB: עוצר כדי לשמור על העלות', async () => {
  const many = Array.from({ length: 151 }, (_, i) => `## קטע ${i}\nתוכן ${i}`).join('\n');
  await assert.rejects(run([{ name: 'big.md', text: doc('POL-BIG', many) }]), /151 קטעים/);
  await assert.rejects(run([{ name: 'huge.md', text: doc('POL-HUGE', '## א\n' + 'x'.repeat(51 * 1024)) }]), /50KB/);
});

test('הסדר קבוע לפי שם הקובץ, גם כשהטופס מעביר אותם בסדר אחר', async () => {
  const out = await run([{ name: '02-b.md', text: doc('POL-B', '## ב\nב') }, { name: '01-a.md', text: doc('POL-A', '## א\nא') }]);
  assert.deepEqual(out.map((c) => c.docId), ['POL-A', 'POL-B']);
});
