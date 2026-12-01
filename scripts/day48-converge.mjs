/**
 * Day 48 · 收敛任务：高温会不会「漏项 / 改格式 / 编内容」？
 *
 * 同一个抽取任务，temp 0 跑 3 次、temp 1.2 跑 3 次，逐次记录：
 *   ① JSON 能不能解析（格式守不守得住）
 *   ② 四个字段齐不齐（漏没漏项）
 *   ③ 有没有原文里没有的内容（编没编）
 *
 * 一个 prompt 只有一个正确答案的活儿 —— 这正是「发散」会伤到你的地方。
 * 跑完用 node --env-file=.env --env-file=.env.local scripts/day48-converge.mjs
 */
import { writeFileSync } from 'node:fs';
import { complete } from './complete.mjs';

const SOURCE =
  '顾客反馈：上周三中午去店里，点了一碗羊肉烩面，28 元，碗挺大但肉只有三片；面条筋道，汤太咸了。店里地面有点滑，桌上有没擦的油渍。服务员态度不错，但上菜等了 25 分钟。';

const TASK =
  '从下面这段顾客反馈里抽取信息，只输出一个 JSON 对象，字段固定为：' +
  '{"菜品": "", "价格": "", "份量评价": "", "卫生评价": ""}。' +
  '不要解释，不要 markdown，不要多余文字。';

const FIELDS = ['菜品', '价格', '份量评价', '卫生评价'];
const RUNS_PER_TEMP = 3;
const TEMPS = [0, 1.2];

const rows = [];

for (const temp of TEMPS) {
  console.log(`\n===== temp = ${temp} =====`);
  for (let run = 1; run <= RUNS_PER_TEMP; run++) {
    const messages = [
      { role: 'system', content: TASK },
      { role: 'user', content: SOURCE },
    ];

    let data;
    try {
      data = await complete(messages, { temperature: temp });
    } catch (err) {
      console.log(`  run ${run}: ❌ ${err.message}`);
      continue;
    }

    const text = (data.choices?.[0]?.message?.content ?? '').trim();
    const tokens = data.usage?.completion_tokens ?? 0;

    // ① 格式：能不能解析
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* 解析失败保持 null */
    }

    // ② 字段齐不齐
    const missing = parsed
      ? FIELDS.filter((f) => !(f in parsed) || String(parsed[f]).trim() === '')
      : FIELDS.slice();

    // ③ 编没编：字段值里出现原文没有的关键数字/词
    const extraNumber = parsed
      ? Object.values(parsed)
          .map(String)
          .join(' ')
          .match(/[0-9]+/g)
          ?.filter((n) => n !== '28' && n !== '25' && n !== '三') ?? []
      : [];

    const grade = !parsed ? '❌格式废' : missing.length ? `⚠️漏${missing.length}项` : '✅完整';

    console.log(
      `  run ${run}: ${grade} | ${tokens} token | 编造数字=${extraNumber.length ? extraNumber.join(',') : '无'}`,
    );
    console.log(`  ${text.replace(/\n/g, ' ').slice(0, 300)}\n`);

    rows.push({
      temp,
      run,
      ok: Boolean(parsed),
      missing,
      extraNumber,
      tokens,
      text,
      at: new Date().toISOString(),
    });
  }
}

console.log('\n===== 汇总 =====');
for (const temp of TEMPS) {
  const g = rows.filter((r) => r.temp === temp);
  const okCount = g.filter((r) => r.ok).length;
  const cleanCount = g.filter((r) => r.ok && r.missing.length === 0).length;
  const avgTok = Math.round(g.reduce((s, r) => s + r.tokens, 0) / (g.length || 1));
  console.log(
    `temp ${temp}: 格式合格 ${okCount}/${g.length} | 字段齐全 ${cleanCount}/${g.length} | 平均 ${avgTok} token`,
  );
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
writeFileSync(
  new URL(`./lab-data/day48-converge-${stamp}.jsonl`, import.meta.url),
  rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
  'utf8',
);
console.log(`\n已写入 scripts/lab-data/day48-converge-${stamp}.jsonl（${rows.length} 条）`);
