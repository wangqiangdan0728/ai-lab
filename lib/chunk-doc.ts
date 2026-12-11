const MAX = 800;

const isHeading = (s: string) => /^#{1,6}\s/.test(s);
const isTable = (s: string) => s.trimStart().startsWith('|');

function splitLong(block: string): string[] {
  if (isTable(block) || block.length <= MAX) return [block];
  const parts = block.split(/(?<=[。！？；])/);
  const out: string[] = [];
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

export function splitDoc(text: string): string[] {
  const chunks: string[] = [];
  let buf = '';
  let pending = '';

  const flush = () => {
    if (!buf.trim()) return;
    chunks.push((pending + '\n\n' + buf).trim());
    pending = '';
    buf = '';
  };

  for (const p of text
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (isHeading(p)) {
      flush();
      pending = pending ? pending + '\n\n' + p : p;
      continue;
    }
    for (const part of splitLong(p)) {
      if (buf && (pending + buf + '\n\n' + part).length > MAX) flush();
      buf = buf ? buf + '\n\n' + part : part;
    }
  }
  flush();
  return chunks;
}
