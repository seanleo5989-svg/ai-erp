// עזר משותף לבדיקות WF13: מריץ קובץ קוד של צומת Code בלי n8n.
// מדמה את $input, $('שם צומת') ו-$getWorkflowStaticData. רשומת Airtable בצורה { id, createdTime, fields }.
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'workflows', 'src');
const load = (file) => fs.readFileSync(path.join(SRC, file), 'utf8');
const items = (list) => ({ all: () => list.map((json) => ({ json })), first: () => ({ json: list[0] }) });

// prevNode / execution: לצמתים שקוראים $prevNode.name או $execution.id (למשל wf13-write-error.js)
function run(code, { input = [{}], nodes = {}, staticData = {}, prevNode, execution } = {}) {
  const $ = (name) => {
    if (!(name in nodes)) throw new Error('צומת לא מוכר בבדיקה: ' + name);
    return items(nodes[name]);
  };
  const out = new Function('$', '$input', '$getWorkflowStaticData', '$prevNode', '$execution', code)(
    $, items(input), () => staticData, prevNode ? { name: prevNode } : undefined, execution || { id: 'test' });
  return out.map((i) => i.json);
}

let seq = 0;
const rec = (fields, createdTime) => {
  seq += 1;
  return { id: 'rec' + String(seq).padStart(14, '0'), createdTime: createdTime || '2026-12-01T10:00:00.000Z', fields };
};
const hook = (body, headers) => [{ headers: Object.assign({ origin: 'http://127.0.0.1:8795', 'x-forwarded-for': '10.0.0.1' }, headers || {}), body }];

module.exports = { load, run, rec, hook };
