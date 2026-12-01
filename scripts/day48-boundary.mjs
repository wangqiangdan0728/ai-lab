/**
 * Day 48 · 边界实验：temperature 能不能突破 system prompt 画的边？
 *
 * 三组对照，同一个问题（同一个模型 deepseek-flash、同样关掉 thinking）：
 *   A 现有 system（"回答尽量三句话以内"）+ temp 1.2  ×3
 *   B 去掉 system                    + temp 1.2  ×3
 *   C 现有 system                    + temp 0    ×1
 *
 * 不看"感觉"，只看三个硬数字：句子数（按 。！？ 切）、字符数、输出 token。
 * 跑完用 node scripts/day48-boundary.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { complete } from './complete.mjs';

const QUESTION = '解释一下 KV cache 的原理。';
const SYSTEM = '你是一个简洁的中文助手，回答尽量三句话以内；';

const GROUPS = [
  { name: 'A 现有system + temp1.2', system: SYSTEM, temperature: 1.2, runs: 3 },
  { name: 'B 无system  + temp1.2', system: null, temperature: 1.2, runs: 3 },
  { name: 'C 现有system + temp0  ', system: SYSTEM, temperature: 0, runs: 1 },
];

function countSentences(text) {
  return text
    .split(/[。！？!?]+/)
    .map((s) => s.trim())
    .filter(Boolean).length;
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
mkdirSync(new URL('./lab-data/', import.meta.url), { recursive: true });
const outFile = new URL(`./lab-data/day48-boundary-${stamp}.jsonl`, import.meta.url);
const rows = [];

console.log(`问题：${QUESTION}`);
console.log(`system：${SYSTEM}\n`);

for (const g of GROUPS) {
  console.log(`\n===== ${g.name} =====`);
  for (let i = 1; i <= g.runs; i++) {
    const messages = g.system
      ? [
          { role: 'system', content: g.system },
          { role: 'user', content: QUESTION },
        ]
      : [{ role: 'user', content: QUESTION }];

    let data;
    try {
      data = await complete(messages, { temperature: g.temperature });
    } catch (err) {
      console.log(`  run ${i}: ❌ 调用失败：${err.message}`);
      continue;
    }

    const text = data.choices?.[0]?.message?.content ?? '';
    const sentences = countSentences(text);
    const chars = text.length;
    const tokens = data.usage?.completion_tokens ?? 0;

    console.log(`  run ${i}: 句数=${sentences}  字数=${chars}  输出token=${tokens}`);
    console.log(`  ${text.replace(/\n/g, '\n  ')}\n`);

    rows.push({
      group: g.name,
      run: i,
      system: g.system,
      temperature: g.temperature,
      sentences,
      chars,
      tokens,
      text,
      at: new Date().toISOString(),
    });
  }
}

// 组内汇总：句数的 min–max
console.log('\n===== 汇总（同组内句数范围）=====');
for (const g of GROUPS) {
  const group = rows.filter((r) => r.group === g.name);
  if (!group.length) continue;
  const s = group.map((r) => r.sentences);
  const c = group.map((r) => r.chars);
  console.log(
    `${g.name} | 句数 ${Math.min(...s)}–${Math.max(...s)} | 字数 ${Math.min(...c)}–${Math.max(...c)} | n=${group.length}`,
  );
}

writeFileSync(outFile, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
console.log(`\n已写入 ${outFile.pathname}（${rows.length} 条）`);
