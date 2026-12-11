import fs from 'node:fs';

const text = fs.readFileSync('docs/阶段二-算账.md', 'utf8');
const MAX = 800;

const isHeading = (s) => /^#{1,6}\s/.test(s);
const isTable = (s) => s.trimStart().startsWith('|');

// 超长段落按句号拆；表格整块不拆（哪怕超长，宁可不切）
function splitLong(block) {
  if (isTable(block) || block.length <= MAX) return [block];
  const parts = block.split(/(?<=[。！？；])/);
  const out = [];
  let buf = '';
  for (const s of parts) {
    if (buf && (buf + s).length > MAX) {
      out.push(buf);
      buf = s;
    } else buf += s;
  }
  if (buf) out.push(buf);
  return out;
}

const chunks = [];
let buf = '';
let pending = ''; // ★ 挂起的标题，可能连着好几个

const flush = () => {
  if (!buf.trim()) return; // 没正文就什么也不收
  chunks.push((pending + '\n\n' + buf).trim());
  pending = '';
  buf = '';
};

for (const p of text
  .split(/\n\s*\n/)
  .map((s) => s.trim())
  .filter(Boolean)) {
  if (isHeading(p)) {
    flush(); // 上一节有正文就收尾
    pending = pending ? pending + '\n\n' + p : p; // ★ 连续标题累积
    continue;
  }
  for (const part of splitLong(p)) {
    if (buf && (pending + buf + '\n\n' + part).length > MAX) flush();
    buf = buf ? buf + '\n\n' + part : part;
  }
}
flush();

// ---- 自检 ----
const dangling = chunks.filter((c) => /(^|\n)#{1,6}\s.*$/.test(c.trimEnd()));
const brokenTable = chunks.filter((c) => {
  const lines = c.split('\n').filter((l) => l.trim().startsWith('|'));
  return (
    lines.length > 0 && !lines.some((l) => /^\|[\s\-:|]+\|$/.test(l.trim()))
  );
});

console.log(`原文 ${text.length} 字 → ${chunks.length} 块`);
console.log('标题悬空:', dangling.length, '｜表格缺表头:', brokenTable.length);
chunks.forEach((c, i) => {
  console.log(`#${i} [${c.length}字] ${c.replace(/\n/g, ' ').slice(0, 40)}…`);
});
