// WF6 · חלוקת מסמכי המדיניות לקטעים, לפני ההעלאה ל-Qdrant.
// הקוד הזה רץ בצומת Code "חלוקה לקטעים" ב-WF6 (מצב Run Once for All Items).
// Why Code: כל קובץ ב-docs/rag מתחיל בכותרת (front matter) עם id, title ו-updated, וכל כותרת ## היא קטע אחד.
// אין צומת מוכן שקורא את הכותרת, מחלק לפי ##, ושומר לכל קטע את המסמך ואת הכותרת שלו (מזה נבנית שורת המקור בתשובת הבוט).
// הקוד גם עוצר לפני שמשלמים על embeddings: קובץ לא נכון, מזהה כפול, יותר מדי קטעים או כתובת Qdrant חסרה.
// הבדיקות המקומיות: tests/wf6-chunks.test.js.

const MAX_FILES = 20;
const MAX_FILE_BYTES = 50 * 1024;
const MAX_CHUNKS = 150;
const DOC_ID = /^POL-[A-Z]+$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

const first = $input.first();
const settings = first.json || {};

const qdrantUrl = String(settings.qdrantUrl || '').trim().replace(/\/+$/u, '');
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/iu.test(qdrantUrl) || /paste|your-cluster/iu.test(qdrantUrl)) {
  throw new Error('חסרה כתובת Qdrant תקינה בצומת "הגדרות". מדביקים את כתובת האשכול, למשל https://xxxx.cloud.qdrant.io:6333');
}

const binary = first.binary || {};
const keys = Object.keys(binary);
if (!keys.length) throw new Error('לא הועלו קבצים. בוחרים את קובצי ה-Markdown מהתיקייה docs/rag.');
if (keys.length > MAX_FILES) throw new Error('הועלו ' + keys.length + ' קבצים. המקסימום הוא ' + MAX_FILES + '.');

// כותרת הקובץ: השורות בין --- ל- --- בתחילתו, בצורה key: value
function readFrontMatter(text, fileName) {
  const m = /^---\n([\s\S]*?)\n---\n?/u.exec(text);
  if (!m) throw new Error('בקובץ ' + fileName + ' חסרה כותרת (front matter) בין שורות ---.');
  const meta = {};
  for (const line of m[1].split('\n')) {
    const at = line.indexOf(':');
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

// כל ## הוא קטע. טקסט לפני ה-## הראשון (חוץ מכותרת #) הופך לקטע עם שם המסמך.
function splitSections(body, title) {
  const lines = body.split('\n').filter((l) => !/^#\s/u.test(l));
  const sections = [];
  let current = { heading: title, lines: [] };
  for (const line of lines) {
    const h = /^##\s+(.+?)\s*$/u.exec(line);
    if (h) {
      sections.push(current);
      current = { heading: h[1], lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  return sections
    .map((s) => ({ heading: s.heading, body: s.lines.join('\n').trim() }))
    .filter((s) => s.body);
}

const docs = [];
const seen = new Map();
for (const key of keys) {
  const fileName = String(binary[key].fileName || key);
  if (/^readme\.md$/iu.test(fileName)) continue; // README מסביר את התיקייה, הוא לא מדיניות
  if (!/\.md$/iu.test(fileName)) throw new Error('הקובץ ' + fileName + ' אינו קובץ Markdown (.md).');

  const buffer = await this.helpers.getBinaryDataBuffer(0, key);
  if (buffer.length > MAX_FILE_BYTES) throw new Error('הקובץ ' + fileName + ' גדול מ-50KB. מחלקים אותו לכמה מסמכים.');
  const text = buffer.toString('utf8').replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');

  const { meta, body } = readFrontMatter(text, fileName);
  if (!DOC_ID.test(meta.id || '')) throw new Error('בקובץ ' + fileName + ' המזהה (id) חסר או לא בפורמט POL-XXX.');
  if (!meta.title) throw new Error('בקובץ ' + fileName + ' חסרה כותרת (title).');
  if (!DATE.test(meta.updated || '')) throw new Error('בקובץ ' + fileName + ' תאריך העדכון (updated) חסר או לא בפורמט YYYY-MM-DD.');
  if (seen.has(meta.id)) throw new Error('המזהה ' + meta.id + ' מופיע גם ב-' + seen.get(meta.id) + ' וגם ב-' + fileName + '.');
  seen.set(meta.id, fileName);

  const sections = splitSections(body, meta.title);
  if (!sections.length) throw new Error('בקובץ ' + fileName + ' אין תוכן אחרי הכותרת.');
  docs.push({ fileName, meta, sections });
}
if (!docs.length) throw new Error('לא נמצא אף מסמך מדיניות (רק README?). בוחרים את קובצי 01–11 מ-docs/rag.');

docs.sort((a, b) => a.fileName.localeCompare(b.fileName));
const runId = String($execution.id);
const uploadedAt = new Date().toISOString();

const out = [];
for (const doc of docs) {
  doc.sections.forEach((s, i) => {
    out.push({
      json: {
        docId: doc.meta.id,
        title: doc.meta.title,
        heading: s.heading,
        section: i + 1,
        updated: doc.meta.updated,
        file: doc.fileName,
        runId,
        uploadedAt,
        qdrantUrl, // בלי / בסוף. צמתי ה-HTTP שאחרי ההעלאה קוראים אותה מכאן
        text: s.heading + '\n' + s.body,
      },
    });
  });
}
if (out.length > MAX_CHUNKS) throw new Error('יצאו ' + out.length + ' קטעים. המקסימום הוא ' + MAX_CHUNKS + ', כדי לשמור על עלות ה-embeddings.');

return out;
